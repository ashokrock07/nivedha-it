const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

function readDB() {
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

// ─── DASHBOARD STATS ─────────────────────────────
app.get('/api/dashboard', (req, res) => {
  const db = readDB();
  const totalStudents = db.students.length;
  const defaulters = db.students.filter(s => s.status === 'overdue');
  const totalDue = defaulters.reduce((sum, s) => sum + s.fee_due, 0);
  const totalCollected = db.students.reduce((sum, s) => sum + s.fee_paid, 0);
  const todayEnquiries = db.enquiries.length;
  const pendingFollowups = db.enquiries.filter(e => e.status === 'followup').length;
  const waLogs = db.whatsapp_logs.length;
  res.json({
    totalStudents,
    defaultersCount: defaulters.length,
    totalDue,
    totalCollected,
    todayEnquiries,
    pendingFollowups,
    waMsgsSent: waLogs,
    batches: db.batches.filter(b => b.status === 'ongoing').length
  });
});

// ─── STUDENTS ─────────────────────────────────────
app.get('/api/students', (req, res) => {
  const db = readDB();
  res.json(db.students);
});

app.post('/api/students', (req, res) => {
  const db = readDB();
  const newStudent = { id: Date.now(), ...req.body, status: 'paid', fee_due: 0, progress: 0 };
  db.students.push(newStudent);
  writeDB(db);
  res.json({ success: true, student: newStudent });
});

app.put('/api/students/:id', (req, res) => {
  const db = readDB();
  const idx = db.students.findIndex(s => s.id == req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  db.students[idx] = { ...db.students[idx], ...req.body };
  writeDB(db);
  res.json({ success: true, student: db.students[idx] });
});

app.delete('/api/students/:id', (req, res) => {
  const db = readDB();
  db.students = db.students.filter(s => s.id != req.params.id);
  writeDB(db);
  res.json({ success: true });
});

// ─── FEES ─────────────────────────────────────────
app.get('/api/fees/defaulters', (req, res) => {
  const db = readDB();
  const defaulters = db.students.filter(s => s.fee_due > 0);
  res.json(defaulters);
});

app.post('/api/fees/remind/:id', (req, res) => {
  const db = readDB();
  const student = db.students.find(s => s.id == req.params.id);
  if (!student) return res.status(404).json({ error: 'Not found' });
  const log = {
    id: Date.now(),
    student: student.name,
    phone: student.phone,
    type: 'fee_reminder',
    message: `Fee reminder: ₹${student.fee_due.toLocaleString()} due`,
    time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    status: 'delivered'
  };
  db.whatsapp_logs.push(log);
  writeDB(db);
  res.json({ success: true, log });
});

app.post('/api/fees/remind-all', (req, res) => {
  const db = readDB();
  const defaulters = db.students.filter(s => s.fee_due > 0);
  const logs = defaulters.map(s => ({
    id: Date.now() + Math.random(),
    student: s.name,
    phone: s.phone,
    type: 'fee_reminder',
    message: `Fee reminder: ₹${s.fee_due.toLocaleString()} due`,
    time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    status: 'delivered'
  }));
  db.whatsapp_logs.push(...logs);
  writeDB(db);
  res.json({ success: true, count: logs.length });
});

// ─── ENQUIRIES ────────────────────────────────────
app.get('/api/enquiries', (req, res) => {
  const db = readDB();
  res.json(db.enquiries);
});

app.post('/api/enquiries', (req, res) => {
  const db = readDB();
  const enq = { id: Date.now(), date: new Date().toISOString().split('T')[0], status: 'followup', ...req.body };
  db.enquiries.push(enq);
  const waLog = {
    id: Date.now() + 1,
    student: enq.name,
    phone: enq.phone,
    type: 'enquiry_reply',
    message: `Auto-reply sent for ${enq.course} enquiry`,
    time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    status: 'delivered'
  };
  db.whatsapp_logs.push(waLog);
  writeDB(db);
  res.json({ success: true, enquiry: enq });
});

app.put('/api/enquiries/:id', (req, res) => {
  const db = readDB();
  const idx = db.enquiries.findIndex(e => e.id == req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  db.enquiries[idx] = { ...db.enquiries[idx], ...req.body };
  writeDB(db);
  res.json({ success: true, enquiry: db.enquiries[idx] });
});

// ─── BATCHES ──────────────────────────────────────
app.get('/api/batches', (req, res) => {
  const db = readDB();
  res.json(db.batches);
});

// ─── STAFF ────────────────────────────────────────
app.get('/api/staff', (req, res) => {
  const db = readDB();
  res.json(db.staff);
});

// ─── WHATSAPP BOT ─────────────────────────────────
app.get('/api/whatsapp/logs', (req, res) => {
  const db = readDB();
  res.json(db.whatsapp_logs.slice().reverse().slice(0, 20));
});

app.post('/api/whatsapp/bot', (req, res) => {
  const { message, phone } = req.body;
  const db = readDB();
  const msg = (message || '').toLowerCase().trim();
  let reply = '';

  const student = db.students.find(s => s.phone === phone);

  if (msg === 'hi' || msg === 'hello' || msg === 'namaste') {
    reply = `Namaste! Nivedha IT ki welcome cheyaledamu! 🙏\n\nMeeru emi cheyalante help kavali?\n\n1️⃣ Course Details\n2️⃣ Fee Enquiry\n3️⃣ Demo Class Book\n4️⃣ Batch Schedule\n5️⃣ Placement Info\n\nNumber reply cheyyi.`;
  } else if (msg === '1' || msg.includes('course')) {
    reply = `Nivedha IT Courses:\n\n💻 Development:\n• Java Full Stack — ₹35,000\n• Python Full Stack — ₹35,000\n• MERN Stack — ₹38,000\n• .NET Full Stack — ₹35,000\n\n📊 Data & AI:\n• Data Science — ₹40,000\n• Machine Learning — ₹42,000\n• Power BI — ₹20,000\n\n☁️ Cloud:\n• AWS — ₹38,000\n• Azure — ₹38,000\n• DevOps — ₹35,000\n\nDemo class kosam DEMO reply cheyyi!`;
  } else if (msg === '2' || msg.includes('fee')) {
    if (student) {
      if (student.fee_due > 0) {
        reply = `Hello ${student.name}! 👋\n\nFee Details:\nCourse: ${student.course}\nTotal Fee: ₹${student.fee_total.toLocaleString()}\nPaid: ₹${student.fee_paid.toLocaleString()}\n⚠️ Due: ₹${student.fee_due.toLocaleString()}\nDue Date: ${student.due_date}\n\nPayment: Google Pay / PhonePe\n📞 Contact: 040-XXXXXXX`;
      } else {
        reply = `Hello ${student.name}! ✅\n\nFee fully paid! Thank you!\nCourse: ${student.course}\nProgress: ${student.progress}%\n\nKudaina queries unte office ki contact cheyyi.`;
      }
    } else {
      reply = `Fee details kosam mee registered mobile number tho message cheyyi or office contact cheyyi:\n📞 040-XXXXXXX\n🕐 9am-7pm (Mon-Sat)`;
    }
  } else if (msg === '3' || msg === 'demo' || msg.includes('demo')) {
    reply = `Demo Class Book Cheyyadaniki:\n\n📅 Available Slots:\n• Java Full Stack — Dec 20, 10am\n• Python Full Stack — Dec 21, 11am\n• Data Science — Dec 22, 10am\n• AWS DevOps — Dec 23, 3pm\n• Machine Learning — Dec 24, 10am\n\nMee pera and preferred course reply cheyyi — confirm chestamu! ✅`;
  } else if (msg === '4' || msg.includes('batch') || msg.includes('timing')) {
    reply = `Batch Timings:\n\n🌅 Morning: 9am–12pm (Mon–Sat)\n🌆 Evening: 6pm–9pm (Mon–Sat)\n🗓️ Weekend: Sat–Sun 9am–1pm\n\nCurrent running batches: 6\nNext batch starts: Dec 20\n\nSeat availability kosam call cheyyi: 040-XXXXXXX`;
  } else if (msg === '5' || msg.includes('placement')) {
    reply = `Nivedha IT Placement Record 2024:\n\n✅ Placement Rate: 89%\n💰 Avg Package: ₹4.5 LPA\n🏢 Hiring Companies:\nTCS, Infosys, Wipro, Accenture,\nHCL, Capgemini, Tech Mahindra\n\n"3 months lo job vacchindi!" — Kiran\n"Mock interviews chala help chesayi" — Divya\n\nMore info: visit our office! 🙏`;
  } else {
    reply = `Mee message received! 🙏\n\nNivedha IT team meeru tvaralone respond chestaru.\n\n📞 Direct contact: 040-XXXXXXX\n🕐 Timings: 9am-7pm (Mon-Sat)\n\nOr options choose cheyyi:\n1️⃣ Courses  2️⃣ Fee  3️⃣ Demo  4️⃣ Batches`;
  }

  const log = {
    id: Date.now(),
    student: student ? student.name : 'New Enquiry',
    phone,
    type: 'bot_reply',
    message: `Bot replied: ${reply.substring(0, 60)}...`,
    time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    status: 'delivered'
  };
  db.whatsapp_logs.push(log);
  writeDB(db);

  res.json({ success: true, reply });
});

// ─── SERVE FRONTEND ───────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Nivedha IT Server running on http://localhost:${PORT}`);
});
