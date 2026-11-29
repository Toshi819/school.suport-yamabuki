const crypto = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { defineString } = require("firebase-functions/params");
const { HttpsError, onCall } = require("firebase-functions/v2/https");

initializeApp();

const database = getFirestore();
const firebaseAuth = getAuth();
const firebaseWebApiKey = defineString("FIREBASE_WEB_API_KEY", {
  default: "AIzaSyBjHkhDO-lPnoIxN8Of5pWeqEQUiwiMtCQ",
});

const genericLoginError = () => new HttpsError(
  "unauthenticated",
  "ログインに失敗しました。メールアドレスまたはユーザー名とパスワードを確認してください。",
);

async function enforceIpRateLimit(ipAddress) {
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 60;
  const now = Date.now();
  const key = crypto.createHash("sha256").update(ipAddress || "unknown").digest("hex");
  const reference = database.collection("_usernameLoginRateLimits").doc(key);
  let blocked = false;

  await database.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const data = snapshot.exists ? snapshot.data() : {};
    const existingWindowStart = Number(data.windowStart || 0);
    const sameWindow = existingWindowStart > 0 && now - existingWindowStart < windowMs;
    const attempts = sameWindow ? Number(data.attempts || 0) : 0;

    if (attempts >= maxAttempts) {
      blocked = true;
      return;
    }

    transaction.set(reference, {
      windowStart: sameWindow ? existingWindowStart : now,
      attempts: attempts + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  if (blocked) {
    throw new HttpsError("resource-exhausted", "ログイン試行が多すぎます。しばらく待ってから再度お試しください。");
  }
}

exports.signInWithUsername = onCall({ maxInstances: 10 }, async (request) => {
  const username = String(request.data?.username || "").trim();
  const password = String(request.data?.password || "");

  if (!username || username.includes("@") || username.length > 80 || !password || password.length > 256) {
    throw genericLoginError();
  }

  await enforceIpRateLimit(request.rawRequest.ip);

  try {
    const profiles = await database.collection("users")
      .where("username", "==", username)
      .limit(2)
      .get();

    if (profiles.size !== 1) throw genericLoginError();

    const uid = profiles.docs[0].id;
    const user = await firebaseAuth.getUser(uid);
    if (!user.email || user.disabled) throw genericLoginError();

    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseWebApiKey.value()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, password, returnSecureToken: true }),
      },
    );

    if (!response.ok) throw genericLoginError();
    const result = await response.json();
    if (result.localId !== uid) throw genericLoginError();

    return { customToken: await firebaseAuth.createCustomToken(uid) };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw genericLoginError();
  }
});
