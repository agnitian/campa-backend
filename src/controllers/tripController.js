const { Trip } = require('../models/Trip');
const { Vehicle } = require('../models/Vehicle');
const { User } = require('../models/User');
const { Product } = require('../models/Product');

const STATUSES = ['pending', 'in-progress', 'completed', 'cancelled'];

function sanitizeItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((it) => ({
      name: String(it.name || '').trim(),
      qty: Math.max(0, Number(it.qty) || 0),
      price: Math.max(0, Number(it.price) || 0),
    }))
    .filter((it) => it.name && it.qty > 0);
}

// Aggregate qty per product name (case-insensitive lookup but preserve input casing)
function sumByName(items) {
  const m = new Map();
  for (const it of items) {
    m.set(it.name, (m.get(it.name) || 0) + Number(it.qty || 0));
  }
  return m;
}

// Validate that loaded items don't exceed available product stock.
// `existingItems` = items already on this trip (for updates), so we only check
// the *additional* quantity the user is trying to load.
// Returns null if valid, or an error message.
async function validateAgainstStock(newItems, existingItems = []) {
  const newTotals = sumByName(newItems);
  const oldTotals = sumByName(existingItems);
  const names = Array.from(newTotals.keys());
  if (names.length === 0) return null;

  const products = await Product.find({});
  const byLower = new Map(products.map((p) => [p.name.toLowerCase(), p]));

  for (const name of names) {
    const product = byLower.get(name.toLowerCase());
    if (!product) {
      return `"${name}" is not in the product catalog. Pick a product from the list.`;
    }
    const wanted = newTotals.get(name) || 0;
    const already = oldTotals.get(name) || 0;
    const delta = wanted - already;
    if (delta > 0 && delta > Number(product.stock || 0)) {
      const available = Number(product.stock || 0) + already;
      return `Cannot load ${wanted} of "${product.name}" — only ${available} available in stock.`;
    }
  }
  return null;
}

// Apply stock adjustments after save. `delta` per product = newQty - oldQty.
// Decrements product.stock (so loading consumes warehouse stock). Negative delta restores.
async function applyStockDelta(newItems, existingItems = []) {
  const newTotals = sumByName(newItems);
  const oldTotals = sumByName(existingItems);
  const names = new Set([...newTotals.keys(), ...oldTotals.keys()]);
  if (names.size === 0) return;
  const products = await Product.find({});
  const byLower = new Map(products.map((p) => [p.name.toLowerCase(), p]));
  for (const name of names) {
    const delta = (newTotals.get(name) || 0) - (oldTotals.get(name) || 0);
    if (delta === 0) continue;
    const product = byLower.get(name.toLowerCase());
    if (!product) continue;
    product.stock = Math.max(0, Number(product.stock || 0) - delta);
    await product.save();
  }
}

async function generateTripNumber() {
  const year = new Date().getFullYear();
  const prefix = `TRP-${year}-`;
  const last = await Trip.findOne({ tripNumber: new RegExp(`^${prefix}`) }).sort({ tripNumber: -1 });
  const nextSeq = last ? Number(last.tripNumber.split('-').pop()) + 1 : 1;
  return `${prefix}${String(nextSeq).padStart(3, '0')}`;
}

/** GET /api/trips — admin: all; delivery: own */
exports.list = async (req, res) => {
  const filter = {};
  if (req.user.role === 'delivery') filter.driver = req.user._id;
  if (req.query.status && STATUSES.includes(req.query.status)) filter.status = req.query.status;

  if (req.query.from || req.query.to) {
    filter.date = {};
    if (req.query.from) filter.date.$gte = new Date(req.query.from);
    if (req.query.to) {
      const to = new Date(req.query.to);
      to.setHours(23, 59, 59, 999);
      filter.date.$lte = to;
    }
  }
  if (req.query.driver) filter.driver = req.query.driver;
  if (req.query.vehicle) filter.vehicle = req.query.vehicle;

  const trips = await Trip.find(filter)
    .populate('driver', 'name phone avatarUrl')
    .populate('vehicle', 'plate model route')
    .populate('returnRequest.reviewedBy', 'name')
    .sort({ date: -1, createdAt: -1 });
  res.json({ trips: trips.map((t) => t.toSafeJSON()) });
};

/** GET /api/trips/fleet — admin & delivery: live snapshot of active trips per vehicle (read-only) */
exports.fleet = async (req, res) => {
  const trips = await Trip.find({ status: { $in: ['pending', 'in-progress'] } })
    .populate('driver', 'name phone')
    .populate('vehicle', 'plate model route')
    .sort({ date: -1, createdAt: -1 });

  // Keep only the most-recent active trip per vehicle.
  const seen = new Set();
  const snapshot = [];
  for (const t of trips) {
    const vid = t.vehicle ? String(t.vehicle._id) : `__nv_${t._id}`;
    if (seen.has(vid)) continue;
    seen.add(vid);
    const safe = t.toSafeJSON();
    snapshot.push({
      tripId: safe.id,
      tripNumber: safe.tripNumber,
      status: safe.status,
      date: safe.date,
      vehicle: t.vehicle
        ? { id: String(t.vehicle._id), plate: t.vehicle.plate, model: t.vehicle.model, route: t.vehicle.route }
        : null,
      driver: t.driver ? { id: String(t.driver._id), name: t.driver.name } : null,
      items: safe.items, // loaded items
      sales: (safe.sales || []).map((s) => ({ items: s.items, totalUnits: s.totalUnits })),
      loadedUnits: safe.loadedUnits,
      totalUnits: safe.totalUnits,
      isMine: req.user.role === 'delivery' && t.driver && String(t.driver._id) === String(req.user._id),
    });
  }
  res.json({ fleet: snapshot });
};

/** GET /api/trips/:id */
exports.get = async (req, res) => {
  const { id } = req.params;
  const trip = await Trip.findById(id)
    .populate('driver', 'name phone avatarUrl')
    .populate('vehicle', 'plate model route')
    .populate('returnRequest.reviewedBy', 'name');
  if (!trip) return res.status(404).json({ message: 'Trip not found' });
  if (req.user.role === 'delivery' && String(trip.driver?._id || trip.driver) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Not allowed' });
  }
  res.json({ trip: trip.toSafeJSON() });
};

/** POST /api/trips — admin or delivery (delivery records their own deliveries) */
exports.create = async (req, res) => {
  const { driver, vehicle, store, date, status, items, notes } = req.body || {};
  if (!date) return res.status(400).json({ message: 'Date is required' });

  // delivery role records under their own id; admin can pick any delivery user
  let driverDoc;
  if (req.user.role === 'delivery') {
    driverDoc = req.user;
  } else {
    if (!driver) return res.status(400).json({ message: 'Driver is required' });
    driverDoc = await User.findById(driver);
    if (!driverDoc || driverDoc.role !== 'delivery') {
      return res.status(400).json({ message: 'Driver must be an existing delivery user' });
    }
  }

  let vehicleId = null;
  if (req.user.role === 'delivery') {
    // Delivery users always use their assigned vehicle (no choice)
    const own = await Vehicle.findOne({ assignedDriver: req.user._id });
    if (own) vehicleId = own._id;
    // ignore any vehicle field sent by client
  } else if (vehicle) {
    const v = await Vehicle.findById(vehicle);
    if (!v) return res.status(400).json({ message: 'Vehicle not found' });
    vehicleId = v._id;
  }
  if (status && !STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid status' });

  // Block delivery users from starting a new trip while one is already active
  const newStatus = status || (req.user.role === 'delivery' ? 'in-progress' : 'pending');
  if (driverDoc.role === 'delivery' && (newStatus === 'in-progress' || newStatus === 'pending')) {
    const active = await Trip.findOne({
      driver: driverDoc._id,
      status: { $in: ['in-progress', 'pending'] },
    });
    if (active) {
      return res.status(409).json({
        message: `You already have an active trip (${active.tripNumber}). Complete or cancel it before starting a new one.`,
        activeTripId: String(active._id),
        activeTripNumber: active.tripNumber,
      });
    }
  }

  const cleanItems = sanitizeItems(items);
  const stockError = await validateAgainstStock(cleanItems, []);
  if (stockError) return res.status(400).json({ message: stockError });

  const tripNumber = await generateTripNumber();
  const trip = await Trip.create({
    tripNumber,
    driver: driverDoc._id,
    vehicle: vehicleId,
    store: { name: String(store?.name || '').trim(), address: String(store?.address || '').trim() },
    date: new Date(date),
    status: status || (req.user.role === 'delivery' ? 'in-progress' : 'pending'),
    items: cleanItems,
    notes: notes || '',
  });

  await applyStockDelta(cleanItems, []);

  const populated = await trip.populate([
    { path: 'driver', select: 'name phone avatarUrl' },
    { path: 'vehicle', select: 'plate model route' },
  ]);
  res.status(201).json({ trip: populated.toSafeJSON() });
};

/** PATCH /api/trips/:id — admin or owning delivery user */
exports.update = async (req, res) => {
  const { id } = req.params;
  const trip = await Trip.findById(id);
  if (!trip) return res.status(404).json({ message: 'Trip not found' });

  if (req.user.role === 'delivery' && String(trip.driver) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Not allowed' });
  }

  const { driver, vehicle, store, date, status, items, notes } = req.body || {};

  // Only admins can reassign the driver
  if (driver != null && req.user.role === 'admin') {
    const driverDoc = await User.findById(driver);
    if (!driverDoc || driverDoc.role !== 'delivery') {
      return res.status(400).json({ message: 'Driver must be an existing delivery user' });
    }
    trip.driver = driverDoc._id;
  }
  if (vehicle !== undefined) {
    if (req.user.role === 'delivery') {
      // ignore client-supplied vehicle for delivery role; keep server-side assignment
    } else if (!vehicle) {
      trip.vehicle = null;
    } else {
      const v = await Vehicle.findById(vehicle);
      if (!v) return res.status(400).json({ message: 'Vehicle not found' });
      trip.vehicle = v._id;
    }
  }
  if (store) {
    if (store.name != null) trip.store.name = String(store.name).trim();
    if (store.address != null) trip.store.address = String(store.address).trim();
  }
  if (date) trip.date = new Date(date);
  if (status) {
    if (!STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid status' });
    if ((status === 'in-progress' || status === 'pending') && trip.status !== status) {
      const active = await Trip.findOne({
        _id: { $ne: trip._id },
        driver: trip.driver,
        status: { $in: ['in-progress', 'pending'] },
      });
      if (active) {
        return res.status(409).json({
          message: `Driver already has an active trip (${active.tripNumber}). Complete or cancel it first.`,
          activeTripId: String(active._id),
          activeTripNumber: active.tripNumber,
        });
      }
    }
    trip.status = status;
  }
  let stockChanged = false;
  let oldItems = [];
  let newItems = [];
  if (items != null) {
    oldItems = (trip.items || []).map((it) => ({ name: it.name, qty: it.qty, price: it.price }));
    newItems = sanitizeItems(items);
    const stockError = await validateAgainstStock(newItems, oldItems);
    if (stockError) return res.status(400).json({ message: stockError });
    trip.items = newItems;
    stockChanged = true;
  }
  if (notes != null) trip.notes = String(notes);

  await trip.save();
  if (stockChanged) await applyStockDelta(newItems, oldItems);
  const populated = await trip.populate([
    { path: 'driver', select: 'name phone avatarUrl' },
    { path: 'vehicle', select: 'plate model route' },
  ]);
  res.json({ trip: populated.toSafeJSON() });
};

/** PATCH /api/trips/:id/status — delivery can self-update status of own trip */
exports.updateStatus = async (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
  if (!STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid status' });

  const trip = await Trip.findById(id);
  if (!trip) return res.status(404).json({ message: 'Trip not found' });

  if (req.user.role === 'delivery' && String(trip.driver) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Not allowed' });
  }

  // Prevent activating a trip if the same driver already has another active one
  if ((status === 'in-progress' || status === 'pending') && trip.status !== status) {
    const active = await Trip.findOne({
      _id: { $ne: trip._id },
      driver: trip.driver,
      status: { $in: ['in-progress', 'pending'] },
    });
    if (active) {
      return res.status(409).json({
        message: `Driver already has an active trip (${active.tripNumber}). Complete or cancel it first.`,
        activeTripId: String(active._id),
        activeTripNumber: active.tripNumber,
      });
    }
  }

  trip.status = status;
  await trip.save();
  const populated = await trip.populate([
    { path: 'driver', select: 'name phone avatarUrl' },
    { path: 'vehicle', select: 'plate model route' },
  ]);
  res.json({ trip: populated.toSafeJSON() });
};

/** DELETE /api/trips/:id — admin or owning delivery user */
exports.remove = async (req, res) => {
  const { id } = req.params;
  const trip = await Trip.findById(id);
  if (!trip) return res.status(404).json({ message: 'Trip not found' });
  if (req.user.role === 'delivery' && String(trip.driver) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Not allowed' });
  }
  // Restore product stock that was consumed when this trip's items were loaded.
  const oldItems = (trip.items || []).map((it) => ({ name: it.name, qty: it.qty, price: it.price }));
  await trip.deleteOne();
  await applyStockDelta([], oldItems);
  res.json({ message: 'Trip deleted', id });
};

/** PATCH /api/trips/:id/return — delivery submits return for own trip (pending admin approval) */
exports.submitReturn = async (req, res) => {
  const { id } = req.params;
  const { items, note } = req.body || {};
  const trip = await Trip.findById(id);
  if (!trip) return res.status(404).json({ message: 'Trip not found' });
  if (req.user.role === 'delivery' && String(trip.driver) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Not allowed' });
  }
  const cleanItems = Array.isArray(items)
    ? items
        .map((it) => ({ name: String(it.name || '').trim(), qty: Math.max(0, Number(it.qty) || 0) }))
        .filter((it) => it.name && it.qty > 0)
    : [];
  if (cleanItems.length === 0) {
    return res.status(400).json({ message: 'Add at least one return item' });
  }
  trip.returnRequest = {
    status: 'pending',
    items: cleanItems,
    note: String(note || ''),
    submittedAt: new Date(),
    reviewedAt: null,
    reviewedBy: null,
    reviewNote: '',
  };
  await trip.save();
  const populated = await trip.populate([
    { path: 'driver', select: 'name phone avatarUrl' },
    { path: 'vehicle', select: 'plate model route' },
    { path: 'returnRequest.reviewedBy', select: 'name' },
  ]);
  res.json({ trip: populated.toSafeJSON() });
};

/** PATCH /api/trips/:id/return/review — admin approves or rejects pending return */
exports.reviewReturn = async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admin only' });
  const { id } = req.params;
  const { action, note } = req.body || {};
  if (!['approve', 'reject'].includes(action)) {
    return res.status(400).json({ message: 'Action must be approve or reject' });
  }
  const trip = await Trip.findById(id);
  if (!trip) return res.status(404).json({ message: 'Trip not found' });
  if (!trip.returnRequest || trip.returnRequest.status !== 'pending') {
    return res.status(400).json({ message: 'No pending return to review' });
  }
  trip.returnRequest.status = action === 'approve' ? 'approved' : 'rejected';
  trip.returnRequest.reviewedAt = new Date();
  trip.returnRequest.reviewedBy = req.user._id;
  trip.returnRequest.reviewNote = String(note || '');
  // When admin approves the return, the trip is considered completed and the
  // returned product quantities are added back to warehouse stock.
  if (action === 'approve') {
    trip.status = 'completed';
    const returnItems = (trip.returnRequest.items || []).map((it) => ({
      name: String(it.name || '').trim(),
      qty: Math.max(0, Number(it.qty) || 0),
    })).filter((it) => it.name && it.qty > 0);
    if (returnItems.length > 0) {
      // applyStockDelta(new=[], old=returnItems) computes delta = -qty, which
      // increments stock by qty (i.e. returns it to the warehouse).
      await applyStockDelta([], returnItems);
    }
  }
  await trip.save();
  const populated = await trip.populate([
    { path: 'driver', select: 'name phone avatarUrl' },
    { path: 'vehicle', select: 'plate model route' },
    { path: 'returnRequest.reviewedBy', select: 'name' },
  ]);
  res.json({ trip: populated.toSafeJSON() });
};

function sanitizeSaleItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((it) => ({
      name: String(it.name || '').trim(),
      qty: Math.max(0, Number(it.qty) || 0),
      price: Math.max(0, Number(it.price) || 0),
    }))
    .filter((it) => it.name && it.qty > 0);
}

// Validate that a sale's items are part of what was loaded on the trip and that
// (already-sold + this sale) doesn't exceed loaded qty per product.
// `excludeSaleId` is provided when editing an existing sale so we don't
// double-count its previous quantities.
function validateSaleAgainstTrip(trip, newItems, excludeSaleId = null) {
  const loaded = new Map();
  for (const it of trip.items || []) {
    loaded.set(String(it.name).toLowerCase(), { name: it.name, qty: Number(it.qty || 0) });
  }
  const sold = new Map();
  for (const sale of trip.sales || []) {
    if (excludeSaleId && String(sale._id) === String(excludeSaleId)) continue;
    for (const it of sale.items || []) {
      const k = String(it.name).toLowerCase();
      sold.set(k, (sold.get(k) || 0) + Number(it.qty || 0));
    }
  }
  // Aggregate this submission per product
  const wanted = new Map();
  for (const it of newItems) {
    const k = String(it.name).toLowerCase();
    wanted.set(k, (wanted.get(k) || 0) + Number(it.qty || 0));
  }
  for (const [k, qty] of wanted) {
    const load = loaded.get(k);
    if (!load) {
      return `"${newItems.find((x) => x.name.toLowerCase() === k).name}" was not loaded on this trip. Pick a product from the loaded list.`;
    }
    const already = sold.get(k) || 0;
    const remaining = Math.max(0, load.qty - already);
    if (qty > remaining) {
      return `Cannot sell ${qty} of "${load.name}" — only ${remaining} remaining on the vehicle (loaded ${load.qty}, already sold ${already}).`;
    }
  }
  return null;
}

async function tripForSaleOp(req, res) {
  const trip = await Trip.findById(req.params.id);
  if (!trip) {
    res.status(404).json({ message: 'Trip not found' });
    return null;
  }
  if (req.user.role === 'delivery' && String(trip.driver) !== String(req.user._id)) {
    res.status(403).json({ message: 'Not allowed' });
    return null;
  }
  return trip;
}

async function populateAndSend(trip, res, code = 200) {
  const populated = await trip.populate([
    { path: 'driver', select: 'name phone avatarUrl' },
    { path: 'vehicle', select: 'plate model route' },
    { path: 'returnRequest.reviewedBy', select: 'name' },
  ]);
  res.status(code).json({ trip: populated.toSafeJSON() });
}

/** POST /api/trips/:id/sales — record a customer sale against a trip */
exports.addSale = async (req, res) => {
  const trip = await tripForSaleOp(req, res);
  if (!trip) return;
  const { customer, items, date, note } = req.body || {};
  if (!customer || !customer.name || !String(customer.name).trim()) {
    return res.status(400).json({ message: 'Customer name is required' });
  }
  const cleanItems = sanitizeSaleItems(items);
  if (cleanItems.length === 0) {
    return res.status(400).json({ message: 'Add at least one product with quantity' });
  }
  const stockError = validateSaleAgainstTrip(trip, cleanItems);
  if (stockError) return res.status(400).json({ message: stockError });
  trip.sales.push({
    customer: {
      name: String(customer.name).trim(),
      address: String(customer.address || '').trim(),
      phone: String(customer.phone || '').trim(),
    },
    items: cleanItems,
    date: date ? new Date(date) : new Date(),
    note: String(note || ''),
  });
  await trip.save();
  await populateAndSend(trip, res, 201);
};

/** PATCH /api/trips/:id/sales/:saleId — update a sale */
exports.updateSale = async (req, res) => {
  const trip = await tripForSaleOp(req, res);
  if (!trip) return;
  const sale = trip.sales.id(req.params.saleId);
  if (!sale) return res.status(404).json({ message: 'Sale not found' });
  const { customer, items, date, note } = req.body || {};
  if (customer) {
    if (customer.name != null) sale.customer.name = String(customer.name).trim();
    if (customer.address != null) sale.customer.address = String(customer.address).trim();
    if (customer.phone != null) sale.customer.phone = String(customer.phone).trim();
  }
  if (items != null) {
    const cleanItems = sanitizeSaleItems(items);
    if (cleanItems.length === 0) {
      return res.status(400).json({ message: 'Add at least one product with quantity' });
    }
    const stockError = validateSaleAgainstTrip(trip, cleanItems, sale._id);
    if (stockError) return res.status(400).json({ message: stockError });
    sale.items = cleanItems;
  }
  if (date) sale.date = new Date(date);
  if (note != null) sale.note = String(note);
  await trip.save();
  await populateAndSend(trip, res);
};

/** DELETE /api/trips/:id/sales/:saleId — remove a sale */
exports.removeSale = async (req, res) => {
  const trip = await tripForSaleOp(req, res);
  if (!trip) return;
  const sale = trip.sales.id(req.params.saleId);
  if (!sale) return res.status(404).json({ message: 'Sale not found' });
  sale.deleteOne();
  await trip.save();
  await populateAndSend(trip, res);
};
