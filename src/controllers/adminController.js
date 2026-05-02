const PDFDocument = require('pdfkit');
const { CounterSale } = require('../models/CounterSale');
const { Trip } = require('../models/Trip');
const { Product } = require('../models/Product');
const { User } = require('../models/User');
const { StockAdjustment } = require('../models/StockAdjustment');
const { Supplier } = require('../models/Supplier');

// Build a unified, time-sorted feed of customer purchases from
// counter sales and trip sales. Each entry has: when, source, customer{name,phone,address},
// items[{name, qty, price}], totalUnits, totalAmount, ref.
async function buildPurchaseFeed({ from, to, limit = 200 } = {}) {
  const range = {};
  if (from) range.$gte = new Date(from);
  if (to) range.$lte = new Date(to);
  const dateFilter = Object.keys(range).length ? range : null;

  const counterFilter = dateFilter ? { soldAt: dateFilter } : {};
  const [counterDocs, tripDocs] = await Promise.all([
    CounterSale.find(counterFilter).sort({ soldAt: -1 }).limit(500).lean(),
    Trip.find({}).sort({ date: -1 }).limit(500).lean(),
  ]);

  const feed = [];

  for (const cs of counterDocs) {
    const items = (cs.items || []).map((it) => ({ name: it.name, qty: Number(it.qty) || 0, price: 0 }));
    feed.push({
      id: `cs-${cs._id}`,
      source: 'counter',
      ref: '',
      when: cs.soldAt || cs.createdAt,
      customer: {
        name: cs.customer?.name || 'Walk-in',
        phone: cs.customer?.phone || '',
        address: cs.customer?.address || '',
      },
      items,
      totalUnits: items.reduce((s, it) => s + it.qty, 0),
      totalAmount: 0,
      note: cs.note || '',
      handledBy: cs.recordedByName || '',
    });
  }

  for (const t of tripDocs) {
    for (const sale of t.sales || []) {
      const when = sale.date || sale.createdAt;
      if (dateFilter) {
        const d = new Date(when).getTime();
        if (dateFilter.$gte && d < new Date(dateFilter.$gte).getTime()) continue;
        if (dateFilter.$lte && d > new Date(dateFilter.$lte).getTime()) continue;
      }
      const items = (sale.items || []).map((it) => ({
        name: it.name,
        qty: Number(it.qty) || 0,
        price: Number(it.price) || 0,
      }));
      feed.push({
        id: `tr-${t._id}-${sale._id || ''}`,
        source: 'trip',
        ref: t.tripNumber || '',
        when,
        customer: {
          name: sale.customer?.name || '',
          phone: sale.customer?.phone || '',
          address: sale.customer?.address || '',
        },
        items,
        totalUnits: items.reduce((s, it) => s + it.qty, 0),
        totalAmount: items.reduce((s, it) => s + it.qty * it.price, 0),
        note: sale.note || '',
        handledBy: '',
      });
    }
  }

  feed.sort((a, b) => new Date(b.when || 0) - new Date(a.when || 0));
  return feed.slice(0, limit);
}

exports.recentActivity = async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 10));
    const feed = await buildPurchaseFeed({ limit });
    res.json({ activity: feed });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.customerAudit = async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
    const { from, to } = req.query;
    const feed = await buildPurchaseFeed({ from, to, limit });
    res.json({ entries: feed });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.analytics = async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
    const week7Start = new Date(now); week7Start.setDate(week7Start.getDate() - 6); week7Start.setHours(0, 0, 0, 0);
    const week6Start = new Date(now); week6Start.setDate(week6Start.getDate() - 41); week6Start.setHours(0, 0, 0, 0);

    const monthStart = new Date(now); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);

    const [todayFeed, sevenDayFeed, sixWeekFeed, allTrips] = await Promise.all([
      buildPurchaseFeed({ from: todayStart, to: now, limit: 5000 }),
      buildPurchaseFeed({ from: week7Start, to: now, limit: 5000 }),
      buildPurchaseFeed({ from: week6Start, to: now, limit: 50000 }),
      Trip.find({}).select('status returnRequest date').lean(),
    ]);

    const todaysUnits = todayFeed.reduce((s, x) => s + (x.totalUnits || 0), 0);
    const todaysAmount = todayFeed.reduce((s, x) => s + (x.totalAmount || 0), 0);
    const tripsTodayCount = allTrips.filter(
      (t) => t.date && new Date(t.date) >= todayStart && new Date(t.date) <= now,
    ).length;
    const activeTrips = allTrips.filter((t) => t.status === 'in-progress' || t.status === 'pending').length;
    const completedTrips = allTrips.filter((t) => t.status === 'completed').length;
    const tripsWithReturns = allTrips.filter(
      (t) => t.returnRequest && t.returnRequest.status && t.returnRequest.status !== 'none',
    ).length;
    const returnsPending = allTrips.filter(
      (t) => t.returnRequest && t.returnRequest.status === 'pending',
    ).length;
    const returnsRate = allTrips.length > 0 ? (tripsWithReturns / allTrips.length) * 100 : 0;

    // Sales by day (last 7 days)
    const dayBuckets = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now); d.setDate(d.getDate() - i); d.setHours(0, 0, 0, 0);
      dayBuckets.push({ key: d.toDateString(), date: new Date(d), units: 0, amount: 0 });
    }
    sevenDayFeed.forEach((e) => {
      const k = new Date(e.when); k.setHours(0, 0, 0, 0);
      const b = dayBuckets.find((x) => x.date.toDateString() === k.toDateString());
      if (b) {
        b.units += e.totalUnits || 0;
        b.amount += e.totalAmount || 0;
      }
    });
    const salesByDay = dayBuckets.map((b) => ({
      day: b.date.toLocaleDateString('en-IN', { weekday: 'short' }),
      date: b.date.toISOString(),
      units: b.units,
      amount: b.amount,
    }));

    // Sales by week (last 6 weeks)
    const weekBuckets = [];
    for (let i = 5; i >= 0; i -= 1) {
      const start = new Date(now); start.setDate(start.getDate() - i * 7 - 6); start.setHours(0, 0, 0, 0);
      const end = new Date(start); end.setDate(end.getDate() + 7);
      weekBuckets.push({ start, end, units: 0, amount: 0 });
    }
    sixWeekFeed.forEach((e) => {
      const t = new Date(e.when).getTime();
      const b = weekBuckets.find((x) => t >= x.start.getTime() && t < x.end.getTime());
      if (b) {
        b.units += e.totalUnits || 0;
        b.amount += e.totalAmount || 0;
      }
    });
    const salesByWeek = weekBuckets.map((b, idx) => ({
      week: `W${idx + 1}`,
      start: b.start.toISOString(),
      units: b.units,
      amount: b.amount,
    }));

    res.json({
      stats: {
        todaysUnits,
        todaysAmount,
        tripsTodayCount,
        activeTrips,
        completedTrips,
        returnsPending,
        returnsRate: Number(returnsRate.toFixed(1)),
        monthFeedCount: (await buildPurchaseFeed({ from: monthStart, to: now, limit: 50000 })).length,
      },
      salesByDay,
      salesByWeek,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

function rangeWindow(range) {
  const now = new Date();
  const end = now;
  const start = new Date(now);
  if (range === 'day') {
    start.setHours(0, 0, 0, 0);
  } else if (range === 'week') {
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else if (range === 'month') {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  } else {
    start.setHours(0, 0, 0, 0);
  }
  return { start, end };
}

exports.overview = async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
    const yStart = new Date(todayStart); yStart.setDate(yStart.getDate() - 1);
    const week7Start = new Date(now); week7Start.setDate(week7Start.getDate() - 6); week7Start.setHours(0, 0, 0, 0);
    const last30Start = new Date(now); last30Start.setDate(last30Start.getDate() - 29); last30Start.setHours(0, 0, 0, 0);
    const prev15Start = new Date(now); prev15Start.setDate(prev15Start.getDate() - 29); prev15Start.setHours(0, 0, 0, 0);
    const recent15Start = new Date(now); recent15Start.setDate(recent15Start.getDate() - 14); recent15Start.setHours(0, 0, 0, 0);

    const [
      todayFeed, yesterdayFeed, sevenDayFeed, last30Feed, recent15Feed, prev15Feed,
      users, products, allTrips, pendingAdjustments, pendingSuppliers, tripsWithPendingReturns,
    ] = await Promise.all([
      buildPurchaseFeed({ from: todayStart, to: now, limit: 5000 }),
      buildPurchaseFeed({ from: yStart, to: todayStart, limit: 5000 }),
      buildPurchaseFeed({ from: week7Start, to: now, limit: 10000 }),
      buildPurchaseFeed({ from: last30Start, to: now, limit: 50000 }),
      buildPurchaseFeed({ from: recent15Start, to: now, limit: 50000 }),
      buildPurchaseFeed({ from: prev15Start, to: recent15Start, limit: 50000 }),
      User.find({}).select('role active').lean(),
      Product.find({}).select('name stock active').lean(),
      Trip.find({}).select('status date').lean(),
      StockAdjustment.find({ status: 'pending' })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      Supplier.find({ approvalStatus: 'pending' })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      Trip.find({ 'returnRequest.status': 'pending' })
        .sort({ 'returnRequest.submittedAt': -1 })
        .limit(10)
        .select('tripNumber driver returnRequest')
        .populate('driver', 'name')
        .lean(),
    ]);

    const sumUnits = (f) => f.reduce((s, x) => s + (x.totalUnits || 0), 0);

    // KPIs
    const todayUnits = sumUnits(todayFeed);
    const yUnits = sumUnits(yesterdayFeed);
    const salesDelta = yUnits > 0 ? ((todayUnits - yUnits) / yUnits) * 100 : 0;

    const tripsToday = allTrips.filter((t) => t.date && new Date(t.date) >= todayStart).length;
    const tripsTodayCompleted = allTrips.filter(
      (t) => t.date && new Date(t.date) >= todayStart && t.status === 'completed',
    ).length;

    const stockUnits = products.reduce((s, p) => s + (Number(p.stock) || 0), 0);
    const stockSkus = products.filter((p) => p.active !== false).length;

    const activeUsers = users.filter((u) => u.active !== false).length;
    const onlineUsers = users.filter((u) => u.active !== false && u.role !== 'admin').length;

    // Units by day (last 7 days)
    const dayBuckets = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now); d.setDate(d.getDate() - i); d.setHours(0, 0, 0, 0);
      dayBuckets.push({ key: d.toDateString(), date: new Date(d), units: 0 });
    }
    sevenDayFeed.forEach((e) => {
      const k = new Date(e.when); k.setHours(0, 0, 0, 0);
      const b = dayBuckets.find((x) => x.date.toDateString() === k.toDateString());
      if (b) b.units += e.totalUnits || 0;
    });
    const unitsByDay = dayBuckets.map((b) => ({
      day: b.date.toLocaleDateString('en-IN', { weekday: 'short' }),
      units: b.units,
    }));

    // Top products (last 30 days), with growth (recent 15d vs prior 15d)
    const aggItems = (feed) => {
      const m = new Map();
      feed.forEach((r) => {
        (r.items || []).forEach((it) => {
          const key = (it.name || '').trim();
          if (!key) return;
          m.set(key, (m.get(key) || 0) + (Number(it.qty) || 0));
        });
      });
      return m;
    };
    const totalsLast30 = aggItems(last30Feed);
    const totalsRecent = aggItems(recent15Feed);
    const totalsPrev = aggItems(prev15Feed);

    const palette = ['#dc2626', '#ea580c', '#16a34a', '#7c3aed', '#2563eb', '#0d9488'];
    const topProducts = Array.from(totalsLast30.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, sold], idx) => {
        const recent = totalsRecent.get(name) || 0;
        const prev = totalsPrev.get(name) || 0;
        const growth = prev > 0 ? ((recent - prev) / prev) * 100 : recent > 0 ? 100 : 0;
        return {
          name,
          sold,
          growth: `${growth >= 0 ? '+' : ''}${growth.toFixed(0)}%`,
          color: palette[idx % palette.length],
        };
      });

    // Recent activity from purchase feed (last 5)
    const recentFeed = await buildPurchaseFeed({ limit: 5 });
    const recentActivity = recentFeed.map((r, idx) => {
      const isTrip = r.source === 'trip';
      const itemsStr = (r.items || []).slice(0, 2).map((it) => `${it.name} x${it.qty}`).join(', ');
      return {
        id: r.id || idx,
        who: r.customer?.name || (isTrip ? 'Trip customer' : 'Walk-in'),
        role: isTrip ? 'Delivery' : 'Counter',
        action: isTrip
          ? `Trip ${r.ref || ''} sale — ${itemsStr || `${r.totalUnits} units`}`
          : `Counter sale — ${itemsStr || `${r.totalUnits} units`}`,
        when: r.when,
        tagBg: isTrip ? '#f3e8ff' : '#dbeafe',
        tagColor: isTrip ? '#7c3aed' : '#2563eb',
      };
    });

    // Pending approvals (combined)
    const pendingApprovals = [];
    pendingAdjustments.forEach((a) => {
      const totalQty = (a.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0);
      pendingApprovals.push({
        id: `SA-${String(a._id).slice(-6).toUpperCase()}`,
        label: `Stock adjustment: ${totalQty} units (${(a.items || []).length} item${(a.items || []).length === 1 ? '' : 's'})`,
        who: a.requestedByName || a.requestedByRole || 'Counter',
        priority: 'High',
        kind: 'stockAdjustment',
      });
    });
    pendingSuppliers.forEach((s) => {
      pendingApprovals.push({
        id: `SP-${String(s._id).slice(-6).toUpperCase()}`,
        label: `New supplier: ${s.name}`,
        who: s.requestedByName || s.requestedByRole || 'Counter',
        priority: 'Med',
        kind: 'supplier',
      });
    });
    tripsWithPendingReturns.forEach((t) => {
      const qty = (t.returnRequest?.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0);
      pendingApprovals.push({
        id: `RT-${(t.tripNumber || String(t._id)).slice(-6)}`,
        label: `Return request: ${qty} units (${t.tripNumber || ''})`,
        who: t.driver?.name || 'Delivery',
        priority: 'High',
        kind: 'returnRequest',
      });
    });
    pendingApprovals.splice(8);

    // Team split (real role counts)
    const roleCounts = users.reduce((acc, u) => {
      if (u.active === false) return acc;
      const k = (u.role || 'other').toLowerCase();
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {});
    const teamSplit = [
      { name: 'Delivery', value: roleCounts.delivery || 0, color: '#7c3aed' },
      { name: 'Counter', value: roleCounts.counter || 0, color: '#2563eb' },
      { name: 'Admin', value: roleCounts.admin || 0, color: '#e11d48' },
    ].filter((x) => x.value > 0);

    res.json({
      stats: {
        salesTodayUnits: todayUnits,
        salesTodayDelta: Number(salesDelta.toFixed(1)),
        activeUsers,
        onlineUsers,
        tripsToday,
        tripsTodayCompleted,
        stockUnits,
        stockSkus,
      },
      unitsByDay,
      topProducts,
      recentActivity,
      pendingApprovals,
      teamSplit,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.reportsSummary = async (req, res) => {
  try {
    const dayFeed = await buildPurchaseFeed({
      from: rangeWindow('day').start,
      to: rangeWindow('day').end,
      limit: 5000,
    });
    const weekFeed = await buildPurchaseFeed({
      from: rangeWindow('week').start,
      to: rangeWindow('week').end,
      limit: 5000,
    });
    const monthFeed = await buildPurchaseFeed({
      from: rangeWindow('month').start,
      to: rangeWindow('month').end,
      limit: 5000,
    });
    const sumUnits = (f) => f.reduce((s, x) => s + (x.totalUnits || 0), 0);
    const sumAmount = (f) => f.reduce((s, x) => s + (x.totalAmount || 0), 0);
    res.json({
      day: { count: dayFeed.length, units: sumUnits(dayFeed), amount: sumAmount(dayFeed) },
      week: { count: weekFeed.length, units: sumUnits(weekFeed), amount: sumAmount(weekFeed) },
      month: { count: monthFeed.length, units: sumUnits(monthFeed), amount: sumAmount(monthFeed) },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.reportPdf = async (req, res) => {
  try {
    const { range } = req.params;
    if (!['day', 'week', 'month'].includes(range)) {
      return res.status(400).json({ message: 'Invalid range. Use day, week, or month.' });
    }
    const { start, end } = rangeWindow(range);
    const feed = await buildPurchaseFeed({ from: start, to: end, limit: 5000 });

    const totalUnits = feed.reduce((s, x) => s + (x.totalUnits || 0), 0);
    const totalAmount = feed.reduce((s, x) => s + (x.totalAmount || 0), 0);
    const counterRows = feed.filter((r) => r.source === 'counter');
    const tripRows = feed.filter((r) => r.source === 'trip');
    const counterUnits = counterRows.reduce((s, x) => s + (x.totalUnits || 0), 0);
    const tripUnits = tripRows.reduce((s, x) => s + (x.totalUnits || 0), 0);
    const tripAmount = tripRows.reduce((s, x) => s + (x.totalAmount || 0), 0);
    const uniqueCustomers = new Set(
      feed
        .map((r) => (r.customer?.phone || r.customer?.name || '').trim().toLowerCase())
        .filter(Boolean),
    ).size;

    // Top items aggregation
    const itemMap = new Map();
    feed.forEach((r) => {
      (r.items || []).forEach((it) => {
        const key = it.name;
        const cur = itemMap.get(key) || { name: it.name, qty: 0, amount: 0 };
        cur.qty += Number(it.qty) || 0;
        cur.amount += (Number(it.qty) || 0) * (Number(it.price) || 0);
        itemMap.set(key, cur);
      });
    });
    const topItems = Array.from(itemMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 10);

    // Day breakdown for week/month
    const dayMap = new Map();
    feed.forEach((r) => {
      const d = new Date(r.when);
      d.setHours(0, 0, 0, 0);
      const k = d.toISOString();
      const cur = dayMap.get(k) || { date: d, count: 0, units: 0, amount: 0 };
      cur.count += 1;
      cur.units += r.totalUnits || 0;
      cur.amount += r.totalAmount || 0;
      dayMap.set(k, cur);
    });
    const dayBreakdown = Array.from(dayMap.values()).sort((a, b) => a.date - b.date);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="rl-traders-${range}-report-${Date.now()}.pdf"`,
    );

    const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false });
    doc.pipe(res);

    const PAGE_W = 595.28;
    const PAGE_H = 841.89;
    const M = 40; // content margin
    const ACCENT = '#e11d48';
    const ACCENT_DARK = '#9f1239';
    const INK = '#111827';
    const SUB = '#6b7280';
    const LINE = '#e5e7eb';
    const SOFT = '#f9fafb';

    const rangeLabel = { day: 'Daily Report', week: 'Weekly Report', month: 'Monthly Report' }[range];
    const fmtINR = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const fmtDateTime = (d) =>
      new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const fmtDate = (d) =>
      new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

    const drawHeader = () => {
      // Accent bar
      doc.rect(0, 0, PAGE_W, 70).fill(ACCENT);
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(20).text('R.L. TRADERS', M, 20);
      doc.font('Helvetica').fontSize(10).fillColor('#ffe4e6').text('Sales & Operations Report', M, 44);
      // Right side range
      doc.font('Helvetica-Bold').fontSize(13).fillColor('#fff').text(rangeLabel, M, 22, { width: PAGE_W - M * 2, align: 'right' });
      doc.font('Helvetica').fontSize(9).fillColor('#ffe4e6').text(
        `${fmtDate(start)}  to  ${fmtDate(end)}`,
        M, 46, { width: PAGE_W - M * 2, align: 'right' },
      );
    };

    const drawFooter = (pageNum) => {
      const fy = PAGE_H - 28;
      doc.moveTo(M, fy - 6).lineTo(PAGE_W - M, fy - 6).strokeColor(LINE).lineWidth(0.5).stroke();
      doc.font('Helvetica').fontSize(8).fillColor(SUB).text(
        `Generated on ${fmtDateTime(new Date())}`,
        M, fy, { width: PAGE_W - M * 2, align: 'left' },
      );
      doc.text(`Page ${pageNum}`, M, fy, { width: PAGE_W - M * 2, align: 'right' });
      doc.text('R.L. Traders — Confidential', M, fy + 10, { width: PAGE_W - M * 2, align: 'center' });
    };

    let pageNum = 0;
    const newPage = () => {
      pageNum += 1;
      doc.addPage({ size: 'A4', margin: 0 });
      drawHeader();
      drawFooter(pageNum);
      doc.y = 90;
    };

    const ensureSpace = (h) => {
      if (doc.y + h > PAGE_H - 50) newPage();
    };

    const sectionTitle = (label) => {
      ensureSpace(30);
      doc.font('Helvetica-Bold').fontSize(11).fillColor(ACCENT_DARK).text(label.toUpperCase(), M, doc.y);
      const ty = doc.y + 2;
      doc.moveTo(M, ty).lineTo(PAGE_W - M, ty).strokeColor(LINE).lineWidth(0.7).stroke();
      doc.moveDown(0.6);
    };

    newPage();

    // KPI cards row
    const kpis = [
      { label: 'Transactions', value: String(feed.length), color: ACCENT },
      { label: 'Units Sold', value: String(totalUnits), color: '#16a34a' },
      { label: 'Total Amount', value: fmtINR(totalAmount), color: '#2563eb' },
      { label: 'Customers', value: String(uniqueCustomers || 0), color: '#7c3aed' },
    ];
    const cardW = (PAGE_W - M * 2 - 12 * 3) / 4;
    const cardH = 56;
    const cardY = doc.y;
    kpis.forEach((k, i) => {
      const x = M + i * (cardW + 12);
      doc.roundedRect(x, cardY, cardW, cardH, 6).fillAndStroke(SOFT, LINE);
      doc.fillColor(SUB).font('Helvetica').fontSize(8.5).text(k.label.toUpperCase(), x + 10, cardY + 8, { width: cardW - 20 });
      doc.fillColor(k.color).font('Helvetica-Bold').fontSize(15).text(k.value, x + 10, cardY + 24, { width: cardW - 20 });
    });
    doc.y = cardY + cardH + 14;

    // Source breakdown
    sectionTitle('Source Breakdown');
    const sbY = doc.y;
    const halfW = (PAGE_W - M * 2 - 12) / 2;
    [
      { title: 'Counter Sales', count: counterRows.length, units: counterUnits, color: '#16a34a' },
      { title: 'Trip / Delivery Sales', count: tripRows.length, units: tripUnits, amount: tripAmount, color: '#2563eb' },
    ].forEach((b, i) => {
      const x = M + i * (halfW + 12);
      doc.roundedRect(x, sbY, halfW, 64, 6).fillAndStroke('#fff', LINE);
      doc.fillColor(b.color).font('Helvetica-Bold').fontSize(11).text(b.title, x + 12, sbY + 10);
      doc.fillColor(INK).font('Helvetica').fontSize(9.5);
      doc.text(`Transactions: ${b.count}`, x + 12, sbY + 28);
      doc.text(`Units: ${b.units}`, x + 12, sbY + 42);
      if (b.amount !== undefined) {
        doc.text(`Amount: ${fmtINR(b.amount)}`, x + halfW / 2, sbY + 42);
      }
    });
    doc.y = sbY + 64 + 14;

    // Top items
    if (topItems.length) {
      sectionTitle('Top Items Sold');
      const cols = [
        { key: 'rank', label: '#', x: M, w: 24, align: 'left' },
        { key: 'name', label: 'Item', x: M + 24, w: 280, align: 'left' },
        { key: 'qty', label: 'Qty', x: M + 304, w: 80, align: 'right' },
        { key: 'amount', label: 'Amount', x: M + 384, w: PAGE_W - M - (M + 384), align: 'right' },
      ];
      // Header
      const hY = doc.y;
      doc.rect(M, hY, PAGE_W - M * 2, 20).fill('#fef2f2');
      doc.fillColor(ACCENT_DARK).font('Helvetica-Bold').fontSize(9.5);
      cols.forEach((c) => doc.text(c.label, c.x + 6, hY + 6, { width: c.w - 12, align: c.align }));
      doc.y = hY + 20;
      doc.font('Helvetica').fontSize(9).fillColor(INK);
      topItems.forEach((it, idx) => {
        ensureSpace(18);
        const y = doc.y;
        if (idx % 2 === 1) doc.rect(M, y, PAGE_W - M * 2, 18).fill(SOFT);
        doc.fillColor(INK);
        doc.text(String(idx + 1), cols[0].x + 6, y + 4, { width: cols[0].w - 12 });
        doc.text(it.name, cols[1].x + 6, y + 4, { width: cols[1].w - 12 });
        doc.text(String(it.qty), cols[2].x + 6, y + 4, { width: cols[2].w - 12, align: 'right' });
        doc.text(it.amount ? fmtINR(it.amount) : '-', cols[3].x + 6, y + 4, { width: cols[3].w - 12, align: 'right' });
        doc.y = y + 18;
      });
      doc.moveDown(0.5);
    }

    // Day breakdown (week/month only)
    if ((range === 'week' || range === 'month') && dayBreakdown.length) {
      sectionTitle('Daily Breakdown');
      const cols = [
        { label: 'Date', x: M, w: 140, align: 'left' },
        { label: 'Transactions', x: M + 140, w: 110, align: 'right' },
        { label: 'Units', x: M + 250, w: 100, align: 'right' },
        { label: 'Amount', x: M + 350, w: PAGE_W - M - (M + 350), align: 'right' },
      ];
      const hY = doc.y;
      doc.rect(M, hY, PAGE_W - M * 2, 20).fill('#fef2f2');
      doc.fillColor(ACCENT_DARK).font('Helvetica-Bold').fontSize(9.5);
      cols.forEach((c) => doc.text(c.label, c.x + 6, hY + 6, { width: c.w - 12, align: c.align }));
      doc.y = hY + 20;
      doc.font('Helvetica').fontSize(9).fillColor(INK);
      dayBreakdown.forEach((d, idx) => {
        ensureSpace(18);
        const y = doc.y;
        if (idx % 2 === 1) doc.rect(M, y, PAGE_W - M * 2, 18).fill(SOFT);
        doc.fillColor(INK);
        doc.text(fmtDate(d.date), cols[0].x + 6, y + 4, { width: cols[0].w - 12 });
        doc.text(String(d.count), cols[1].x + 6, y + 4, { width: cols[1].w - 12, align: 'right' });
        doc.text(String(d.units), cols[2].x + 6, y + 4, { width: cols[2].w - 12, align: 'right' });
        doc.text(d.amount ? fmtINR(d.amount) : '-', cols[3].x + 6, y + 4, { width: cols[3].w - 12, align: 'right' });
        doc.y = y + 18;
      });
      doc.moveDown(0.5);
    }

    // Detailed transactions
    sectionTitle('All Transactions');
    if (feed.length === 0) {
      doc.font('Helvetica-Oblique').fontSize(10).fillColor(SUB).text('No transactions in this range.', M, doc.y);
    } else {
      const cols = [
        { label: 'Date / Time', x: M, w: 92, align: 'left' },
        { label: 'Source', x: M + 92, w: 70, align: 'left' },
        { label: 'Customer', x: M + 162, w: 130, align: 'left' },
        { label: 'Items', x: M + 292, w: 160, align: 'left' },
        { label: 'Units', x: M + 452, w: 30, align: 'right' },
        { label: 'Amount', x: M + 482, w: PAGE_W - M - (M + 482), align: 'right' },
      ];
      const drawHead = () => {
        const hY = doc.y;
        doc.rect(M, hY, PAGE_W - M * 2, 20).fill('#fef2f2');
        doc.fillColor(ACCENT_DARK).font('Helvetica-Bold').fontSize(8.8);
        cols.forEach((c) => doc.text(c.label, c.x + 4, hY + 6, { width: c.w - 8, align: c.align }));
        doc.y = hY + 20;
      };
      drawHead();
      doc.font('Helvetica').fontSize(8).fillColor(INK);

      feed.forEach((row, idx) => {
        const itemsStr = (row.items || []).map((it) => `${it.name} x${it.qty}`).join(', ');
        const itemsHeight = doc.heightOfString(itemsStr || '-', { width: cols[3].w - 8 });
        const rowH = Math.max(20, itemsHeight + 8);
        if (doc.y + rowH > PAGE_H - 50) {
          newPage();
          drawHead();
          doc.font('Helvetica').fontSize(8).fillColor(INK);
        }
        const y = doc.y;
        if (idx % 2 === 1) doc.rect(M, y, PAGE_W - M * 2, rowH).fill(SOFT);
        doc.fillColor(INK);
        doc.text(fmtDateTime(row.when), cols[0].x + 4, y + 4, { width: cols[0].w - 8 });
        doc.text(row.source === 'trip' ? `Trip ${row.ref || ''}`.trim() : 'Counter', cols[1].x + 4, y + 4, { width: cols[1].w - 8 });
        const cust = `${row.customer?.name || '-'}${row.customer?.phone ? '\n' + row.customer.phone : ''}`;
        doc.text(cust, cols[2].x + 4, y + 4, { width: cols[2].w - 8 });
        doc.text(itemsStr || '-', cols[3].x + 4, y + 4, { width: cols[3].w - 8 });
        doc.text(String(row.totalUnits || 0), cols[4].x + 4, y + 4, { width: cols[4].w - 8, align: 'right' });
        doc.text(row.totalAmount ? fmtINR(row.totalAmount) : '-', cols[5].x + 4, y + 4, { width: cols[5].w - 8, align: 'right' });
        doc.y = y + rowH;
      });

      // Totals row
      ensureSpace(28);
      const tY = doc.y + 4;
      doc.rect(M, tY, PAGE_W - M * 2, 22).fill(ACCENT);
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(9.5);
      doc.text('TOTAL', M + 8, tY + 6, { width: 200 });
      doc.text(`Units: ${totalUnits}`, M + 220, tY + 6, { width: 150 });
      doc.text(`Amount: ${fmtINR(totalAmount)}`, M + 8, tY + 6, { width: PAGE_W - M * 2 - 16, align: 'right' });
      doc.y = tY + 22;
    }

    doc.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ message: err.message });
    } else {
      res.end();
    }
  }
};
