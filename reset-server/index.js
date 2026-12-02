const express = require("express");
const cors = require("cors");
const admin = require("firebase-admin");

const OWNER_EMAIL = (process.env.OWNER_EMAIL || "dairyfarrmm@gmail.com").toLowerCase().trim();

const DEFAULT_ALLOWED_ORIGINS = [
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

app.use(express.json({ limit: "16kb" }));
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


const PORT = process.env.PORT || 8787;
app.listen(PORT, () => {
  console.log(`Reset server listening on port ${PORT}`);
});
