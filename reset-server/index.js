const express = require("express");
const cors = require("cors");
const admin = require("firebase-admin");

const OWNER_EMAIL = (process.env.OWNER_EMAIL || "dairyfarrmm@gmail.com").toLowerCase().trim();

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:5173",
  "http://localhost:5174",
  "https://dairy-farm-qlw1.onrender.com",
  "https://dairy-farm.tech",
  "https://www.dairy-farm.tech"
];

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean)
  : DEFAULT_ALLOWED_ORIGINS);

if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
  console.error("Missing FIREBASE_SERVICE_ACCOUNT_KEY environment variable.");
  process.exit(1);
}

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

const IS_PRODUCTION = process.env.NODE_ENV === "production";
const ALLOW_LOCALHOST_CORS = process.env.ALLOW_LOCALHOST_CORS === "true";

app.use((_req, res, next) => {
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  next();
});

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const rateLimitStore = new Map();

function rateLimit(req, res, next) {
  if (req.method === "OPTIONS" || req.method === "GET") {
    next();
    return;
  }

  const now = Date.now();
  const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
  let entry = rateLimitStore.get(clientIp);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateLimitStore.set(clientIp, entry);
  }
  entry.count += 1;

  if (rateLimitStore.size > 1000) {
    for (const [ip, record] of rateLimitStore.entries()) {
      if (now > record.resetAt) rateLimitStore.delete(ip);
    }
  }

  res.setHeader("X-RateLimit-Limit", String(RATE_LIMIT_MAX_REQUESTS));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, RATE_LIMIT_MAX_REQUESTS - entry.count)));

  if (entry.count > RATE_LIMIT_MAX_REQUESTS) {
    res.status(429).json({ error: "Too many requests. Please try again later." });
    return;
  }
  next();
}

function isValidEmail(email) {
  return typeof email === "string" && email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const jsonSmall = express.json({ limit: "16kb" });
const jsonImage = express.json({ limit: "8mb" });
app.use((req, res, next) => {
  if (req.path === "/api/scan-milk-sheet") {
    return jsonImage(req, res, next);
  }
  return jsonSmall(req, res, next);
});
app.use(
  cors({
    origin(origin, callback) {
      const isLocalhostOrigin =
        typeof origin === "string" &&
        (/^http:\/\/localhost:\d+$/.test(origin) || /^http:\/\/127\.0\.0\.1:\d+$/.test(origin));
      if (!origin || ALLOWED_ORIGINS.includes(origin) || ((!IS_PRODUCTION || ALLOW_LOCALHOST_CORS) && isLocalhostOrigin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Not allowed by CORS"));
    },
    methods: ["POST", "OPTIONS"]
  })
);
app.use(rateLimit);

app.get("/", (_req, res) => {
  res.json({ ok: true, service: "dairy-farm-reset-server" });
});

app.post("/generatePasswordResetLink", async (req, res) => {
  const targetEmail = (req.body?.email ?? "").toLowerCase().trim();
  if (!isValidEmail(targetEmail)) {
    res.status(400).json({ error: "Valid email is required" });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Sign-in required" });
    return;
  }

  let callerEmail;
  try {
    const decoded = await admin.auth().verifyIdToken(authHeader.split("Bearer ")[1]);
    callerEmail = decoded.email ? decoded.email.toLowerCase() : undefined;
  } catch {
    res.status(401).json({ error: "Invalid token" });
    return;
  }
  if (!callerEmail || (callerEmail !== OWNER_EMAIL && callerEmail !== targetEmail)) {
    res.status(403).json({ error: "Not authorized" });
    return;
  }

  try {
    const link = await admin.auth().generatePasswordResetLink(targetEmail, {
      url: "https://dairy-farm.tech/login"
    });
    const oobCode = new URL(link).searchParams.get("oobCode");

    if (!oobCode) {
      res.status(500).json({ error: "Failed to generate reset code" });
      return;
    }

    res.json({ oobCode });
  } catch (error) {
    if (error && error.code === "auth/user-not-found") {
      res.status(404).json({ error: "No account found for this email" });
      return;
    }
    console.error("generatePasswordResetLink error:", error?.code || error?.message || "unknown error");
    res.status(500).json({ error: "Failed to generate reset code" });
  }
});
app.post("/mintCustomToken", async (req, res) => {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Sign-in required" });
    return;
  }

  try {
    const decoded = await admin.auth().verifyIdToken(authHeader.slice("Bearer ".length));
    if (!decoded.uid) {
      res.status(401).json({ error: "Sign-in required" });
      return;
    }
    const customToken = await admin.auth().createCustomToken(decoded.uid);
    res.json({ customToken });
  } catch (error) {
    console.error("mintCustomToken error:", error?.code || error?.message || "unknown error");
    res.status(401).json({ error: "Could not complete sign-in. Please try again." });
  }
});

app.post("/deleteUserAccount", async (req, res) => {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Sign-in required" });
    return;
  }

  let callerEmail;
  try {
    const decoded = await admin.auth().verifyIdToken(authHeader.slice("Bearer ".length));
    callerEmail = decoded.email ? decoded.email.toLowerCase() : undefined;
  } catch {
    res.status(401).json({ error: "Invalid token" });
    return;
  }

  if (callerEmail !== OWNER_EMAIL) {
    res.status(403).json({ error: "Only the owner can delete user accounts" });
    return;
  }

  const targetEmail = (req.body?.email ?? "").toLowerCase().trim();
  if (!isValidEmail(targetEmail)) {
    res.status(400).json({ error: "Valid email is required" });
    return;
  }
  if (targetEmail === OWNER_EMAIL) {
    res.status(400).json({ error: "Cannot delete the owner account" });
    return;
  }

  try {
    const userRecord = await admin.auth().getUserByEmail(targetEmail);
    await admin.auth().deleteUser(userRecord.uid);
    res.json({ ok: true, deleted: true });
  } catch (error) {
    if (error && error.code === "auth/user-not-found") {
      res.json({ ok: true, deleted: false });
      return;
    }
    console.error("deleteUserAccount error:", error?.code || error?.message || "unknown error");
    res.status(500).json({ error: "Failed to delete auth account" });
  }
});


const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

app.post("/api/scan-milk-sheet", rateLimit, async (req, res) => {
  const geminiApiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!geminiApiKey) {
    res.status(503).json({
      error: "GEMINI_API_KEY is not configured on the server yet."
    });
    return;
  }

  const imageBase64 = typeof req.body?.imageBase64 === "string" ? req.body.imageBase64 : "";
  const mimeType = typeof req.body?.mimeType === "string" ? req.body.mimeType : "image/jpeg";
  const mode = req.body?.mode === "header" || req.body?.mode === "table" ? req.body.mode : "full";
  const side = req.body?.side === "left" || req.body?.side === "right" ? req.body.side : undefined;

  if (!imageBase64 || imageBase64.length < 100) {
    res.status(400).json({ error: "Valid imageBase64 is required." });
    return;
  }

  let prompt;
  let responseSchema;

  if (mode === "header") {
    prompt = `You are reading ONLY the top header of a handwritten Hindi dairy register ("दुग्ध खरीद रजिस्टर").
Extract:
- date: exact handwritten date after "दिनांक" (e.g. "15/12/26")
- dayNumber: day of month as integer (1-31, e.g. 15)
- shiftText: exact handwritten Hindi word after "समय" (usually "सुबह" or "शाम")
  * "सुबह" has स + ु (small curl below स) + ब + ह -> shift = "M"
  * "शाम" or "सांय" has श/स + ा (vertical bar after letter) + म -> shift = "E"
Return ONLY valid JSON matching the schema.`;
    responseSchema = {
      type: "OBJECT",
      properties: {
        date: { type: "STRING" },
        dayNumber: { type: "INTEGER" },
        shiftText: { type: "STRING" },
        shift: { type: "STRING", enum: ["M", "E"] }
      }
    };
  } else {
    const scope = side
      ? `This image is a zoomed-in crop of the ${side.toUpperCase()} table ONLY`
      : `This image has TWO side-by-side tables (left and right)`;

    prompt = `You are reading a handwritten Hindi dairy milk purchase register ("दुग्ध खरीद रजिस्टर").
${scope}.
Columns in order from left to right:
1. क्रम सं० (serial no) — IGNORE
2. कोड सं० (code no) — IGNORE
3. सदस्य का नाम (customer name in Hindi) — EXTRACT as nameHindi + literal English in nameEnglish
4. मात्रा लीटर मे (quantity in liters, e.g. 5.6, 22.35) — EXTRACT as liters (for rate verification)
5. FAT % — IGNORE
6. SNF % — IGNORE
7. मूल्य (price/amount in rupees, e.g. 234, 386, 1263) — EXTRACT as mulya

CRITICAL ACCURACY RULES:
- Read EVERY filled row top to bottom. Do NOT skip any row.
- Do NOT merge duplicate customer rows — emit each row separately (e.g. if सुनीतापाल appears twice, output 2 entries).
- For nameHindi, copy the EXACT Hindi spelling. For nameEnglish, transliterate literally ("सुरेश"->"Suresh", "सौरभ"->"Saurabh", "सुदेश"->"Sudesh", "सुनीतापाल"->"Sunita Pal").
- For mulya (price), check CAREFULLY for 4-digit numbers where the leading "1" sits right next to the left cell line (e.g. "1263" NOT "263", "1153" NOT "153").
- Distinguish handwritten digits carefully: "8" vs "2", "3" vs "8", "0" vs "6", "7" vs "1", "9" vs "4".
- Cross-check internally: Indian milk rate (mulya / liters) is normally between ₹30 and ₹105 per liter. If your reading gives e.g. ₹12/L, re-examine the mulya cell for a missed leading digit!
- Ignore any bottom summary boxes ("संघ से प्राप्त दूध", "समिति द्वारा भेजा गया दूध") and any scribbled vertical numbers along the margin.
Return ONLY valid JSON matching the schema.`;
    responseSchema = {
      type: "OBJECT",
      properties: {
        entries: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              nameHindi: { type: "STRING" },
              nameEnglish: { type: "STRING" },
              liters: { type: "NUMBER" },
              mulya: { type: "NUMBER" }
            },
            required: ["nameHindi", "nameEnglish", "mulya"]
          }
        }
      },
      required: ["entries"]
    };
  }

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;
    const geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: imageBase64 } }
            ]
          }
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
          responseSchema
        }
      })
    });

    if (!geminiRes.ok) {
      const errBody = await geminiRes.text().catch(() => "");
      console.error("Gemini API error:", geminiRes.status, errBody.slice(0, 200));
      res.status(502).json({ error: `Gemini API failed (${geminiRes.status})` });
      return;
    }

    const data = await geminiRes.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJson) {
      res.status(502).json({ error: "Gemini returned an empty response." });
      return;
    }

    res.json(JSON.parse(rawJson));
  } catch (error) {
    console.error("scan-milk-sheet error:", error?.message || error);
    res.status(500).json({ error: "Failed to scan milk sheet." });
  }
});

const PORT = process.env.PORT || 8787;
app.listen(PORT, () => {
  console.log(`Reset server listening on port ${PORT}`);
});
