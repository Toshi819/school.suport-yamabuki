(function () {
  const { auth, db } = window.studyhubFirebase || {};
  const form = document.getElementById("verificationForm");
  const status = document.getElementById("verificationStatus");
  const limitText = document.getElementById("storageLimitText");
  const authEmailStatus = document.getElementById("authEmailVerificationStatus");
  const resendEmailVerificationButton = document.getElementById("resendEmailVerification");

  function formatBytes(bytes) {
    return `${Math.round(Number(bytes || 0) / (1024 * 1024))}MB`;
  }

  async function getUser() {
    return window.studyhubFirebase?.authReady
      ? window.studyhubFirebase.authReady
      : auth?.currentUser;
  }

  function getSaveErrorMessage(error) {
    if (error.code === "permission-denied") return "本人確認情報を保存できませんでした。Firestoreルールを確認してください。";
    return "メールアドレスまたは本人確認情報を保存できませんでした。Firebaseの接続とFirestoreルールを確認してください。";
  }

  async function getFreshAuthUser(user) {
    try {
      await window.studyhubFirebase?.auth?.reloadUser?.(user);
    } catch (error) {
      console.warn("Authentication status could not be refreshed.", error);
    }
    return window.studyhubFirebase?.auth?.currentUser || user;
  }

  async function refreshEmailVerificationStatus(user) {
    const authUser = await getFreshAuthUser(user);
    const email = authUser.email || "メールアドレス未登録";
    const isPasswordAccount = authUser.providerData?.some((provider) => provider.providerId === "password");
    if (authUser.emailVerified) {
      authEmailStatus.textContent = `${email} は確認済みです。`;
      resendEmailVerificationButton.hidden = true;
    } else if (isPasswordAccount) {
      authEmailStatus.textContent = `${email} は未確認です。受信メールのリンクを開いてください。`;
      resendEmailVerificationButton.hidden = false;
    } else {
      authEmailStatus.textContent = `${email} の確認状態はログインプロバイダーで管理されています。`;
      resendEmailVerificationButton.hidden = true;
    }
    return authUser;
  }

  async function loadProfile(user) {
    const snapshot = await db.collection("users").doc(user.uid).get();
    if (!snapshot.exists) return;
    const profile = snapshot.data();
    document.getElementById("schoolEmail").value = profile.schoolEmail || profile.email || user.email || "";
    document.getElementById("fullName").value = profile.fullName || "";
    document.getElementById("studentNumber").value = profile.studentNumber || "";
    if (limitText) {
      limitText.textContent = `現在の資料保存上限: ${formatBytes(profile.storageLimitBytes || window.studyhubAuth.getStorageLimitBytes(profile.verificationStatus))}`;
    }
  }

  (async () => {
    const user = await getUser();
    if (!user) {
      window.location.href = "./index.html";
      return;
    }
    await loadProfile(user);
    await refreshEmailVerificationStatus(user);
  })().catch((error) => {
    console.error(error);
    status.textContent = "本人確認情報を読み込めませんでした。";
  });

  resendEmailVerificationButton.addEventListener("click", async () => {
    const user = await getUser();
    if (!user) return;
    resendEmailVerificationButton.disabled = true;
    try {
      const authUser = await getFreshAuthUser(user);
      if (authUser.emailVerified) {
        authEmailStatus.textContent = `${authUser.email} は確認済みです。`;
        resendEmailVerificationButton.hidden = true;
        return;
      }
      await window.studyhubFirebase.auth.sendEmailVerification(authUser);
      authEmailStatus.textContent = `${authUser.email} に確認メールを再送しました。メール内のリンクを開いてください。`;
    } catch (error) {
      console.error(error);
      authEmailStatus.textContent = error.code === "auth/too-many-requests"
        ? "送信回数が多すぎます。しばらく待ってから再送してください。"
        : "確認メールを送信できませんでした。メールアドレスとFirebaseの設定を確認してください。";
    } finally {
      resendEmailVerificationButton.disabled = false;
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = await getUser();
    if (!user) {
      window.location.href = "./index.html";
      return;
    }

    try {
      const existingSnapshot = await db.collection("users").doc(user.uid).get();
      const existingProfile = existingSnapshot.exists ? existingSnapshot.data() : {};
      const verificationStatus = existingProfile.verificationStatus === "verified" ? "verified" : "submitted";
      const schoolEmail = document.getElementById("schoolEmail").value.trim();
      await db.collection("users").doc(user.uid).set({
        schoolEmail,
        email: existingProfile.email || user.email || "",
        fullName: document.getElementById("fullName").value.trim(),
        studentNumber: document.getElementById("studentNumber").value.trim(),
        verificationStatus,
        storageLimitBytes: existingProfile.storageLimitBytes || window.studyhubAuth.getStorageLimitBytes(verificationStatus),
        verificationSubmittedAt: new Date(),
        updatedAt: new Date(),
      }, { merge: true });
      status.textContent = "本人確認情報を保存しました。再設定メールは登録した学校メールアドレスに送られます。";
      if (limitText) limitText.textContent = "現在の資料保存上限: 50MB（確認待ち）";
    } catch (error) {
      console.error(error);
      status.textContent = getSaveErrorMessage(error);
    }
  });
})();
