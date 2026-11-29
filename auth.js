(function () {
  const firebaseState = window.studyhubFirebase || {
    app: null,
    auth: null,
    db: null,
    isFallback: true,
  };

  const { auth, db } = firebaseState;

  const STORAGE_KEYS = {
    users: "studyhub_users_v1",
    currentUser: "studyhub_current_user_v1",
    classes: "studyhub_classes_v1",
    subjects: "studyhub_subjects_v1",
  };

  function readStorage(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      console.warn("Local storage read failed:", error);
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.warn("Local storage write failed:", error);
      return false;
    }
  }

  function cloneDateValue(value) {
    if (!value) return new Date();
    if (value instanceof Date) return value;
    if (typeof value === "string") return new Date(value);
    return new Date(value.seconds ? value.seconds * 1000 : value);
  }

  function toEmail(username) {
    return `${String(username).trim()}@schoolapp.local`;
  }

  function getProfileFields(profile = {}) {
    const { password, ...safeProfile } = profile;
    return safeProfile;
  }

  const STORAGE_LIMITS = {
    unverified: 50 * 1024 * 1024,
    submitted: 50 * 1024 * 1024,
    verified: 1024 * 1024 * 1024,
  };

  function getStorageLimitBytes(status = "unverified") {
    return STORAGE_LIMITS[status] || STORAGE_LIMITS.unverified;
  }

  const useRemoteBackend = !!(db && auth && typeof navigator !== "undefined" && navigator.onLine !== false);

  function getCurrentUser() {
    return readStorage(STORAGE_KEYS.currentUser, null);
  }

  function setCurrentUser(user) {
    if (!user) {
      writeStorage(STORAGE_KEYS.currentUser, null);
      return null;
    }
    writeStorage(STORAGE_KEYS.currentUser, user);
    return user;
  }

  function getLocalUsers() {
    return readStorage(STORAGE_KEYS.users, {});
  }

  function getLocalSubjects() {
    return readStorage(STORAGE_KEYS.subjects, {});
  }

  function getLocalClasses() {
    return readStorage(STORAGE_KEYS.classes, {});
  }

  function persistLocalSubjects(subjects) {
    writeStorage(STORAGE_KEYS.subjects, subjects);
  }

  function persistLocalClasses(classes) {
    writeStorage(STORAGE_KEYS.classes, classes);
  }

  function getLocalClassesForCurrentUser(uid) {
    const all = getLocalClasses();
    return Object.entries(all)
      .filter(([, value]) => value && value.ownerUid === uid)
      .map(([id, value]) => ({ id, ...value }));
  }

  function upsertLocalClass(id, payload) {
    const all = getLocalClasses();
    all[id] = {
      ...all[id],
      ...payload,
    };
    persistLocalClasses(all);
    return all[id];
  }

  function deleteLocalClass(id) {
    const all = getLocalClasses();
    delete all[id];
    persistLocalClasses(all);
  }

  function upsertLocalSubject(name, payload) {
    const subjects = getLocalSubjects();
    subjects[name] = {
      ...subjects[name],
      ...payload,
      name,
    };
    persistLocalSubjects(subjects);
    return subjects[name];
  }

  async function getNextUserId() {
    if (useRemoteBackend) {
      const counterRef = db.collection("counters").doc("userCounter");
      const counterSnap = await counterRef.get();
      const current = Number(counterSnap.exists ? counterSnap.data().count || 0 : 0);
      const nextNumber = current + 1;
      await counterRef.set({ count: nextNumber }, { merge: true });
      return `SH-${String(nextNumber).padStart(6, "0")}`;
    }

    const users = getLocalUsers();
    const count = Object.keys(users).length + 1;
    return `SH-${String(count).padStart(6, "0")}`;
  }

  async function ensureUserProfile(user, extra = {}) {
    if (useRemoteBackend) {
      try {
        const userRef = db.collection("users").doc(user.uid);
        const userSnap = await userRef.get();

        if (!userSnap.exists) {
          const nextUserId = await getNextUserId();
          const profile = {
            uid: user.uid,
            userId: nextUserId,
            username: user.displayName || extra.username || "ユーザー",
            email: user.email || extra.email || "",
            role: "student",
            provider: extra.provider || user.providerData?.[0]?.providerId || "password",
            verificationStatus: "unverified",
            storageLimitBytes: getStorageLimitBytes("unverified"),
            storageUsedBytes: 0,
            createdAt: new Date(),
            lastLogin: new Date(),
            ...getProfileFields(extra),
          };

          await userRef.set(profile, { merge: true });
          return profile;
        }

        const existingProfile = userSnap.data();
        const profile = {
          ...existingProfile,
          uid: user.uid,
          userId: existingProfile.userId || await getNextUserId(),
          username: user.displayName || extra.username || existingProfile.username || "ユーザー",
          email: user.email || extra.email || existingProfile.email || "",
          role: existingProfile.role || "student",
          provider: extra.provider || user.providerData?.[0]?.providerId || existingProfile.provider || "password",
          verificationStatus: existingProfile.verificationStatus || "unverified",
          storageLimitBytes: existingProfile.storageLimitBytes || getStorageLimitBytes(existingProfile.verificationStatus || "unverified"),
          storageUsedBytes: Number(existingProfile.storageUsedBytes || 0),
          createdAt: existingProfile.createdAt || new Date(),
          lastLogin: new Date(),
          ...getProfileFields(extra),
        };

        await userRef.set(profile, { merge: true });
        return profile;
      } catch (error) {
        console.warn("Firebase profile sync failed, using local storage fallback.", error);
        if (useRemoteBackend) {
          throw error;
        }
      }
    }

    const userRecord = {
      uid: user.uid,
      userId: user.userId || `SH-${String(Object.keys(getLocalUsers()).length + 1).padStart(6, "0")}`,
      username: user.username || user.displayName || extra.username || "ユーザー",
      email: user.email || extra.email || "",
      role: "student",
      provider: user.provider || extra.provider || "password",
      createdAt: cloneDateValue(user.createdAt || new Date()),
      lastLogin: new Date(),
      ...getProfileFields(extra),
    };

    const users = getLocalUsers();
    users[user.uid] = userRecord;
    writeStorage(STORAGE_KEYS.users, users);
    return userRecord;
  }

  async function registerWithEmail(username, email, password) {
    const safeUsername = String(username || "").trim();
    const safeEmail = String(email || "").trim();

    if (!safeUsername || !safeEmail || !password) {
      throw new Error("ユーザー名、メールアドレス、パスワードを入力してください");
    }

    const users = getLocalUsers();
    const existingUser = Object.values(users).find((entry) => entry.username === safeUsername || entry.email === safeEmail);
    if (existingUser) {
      throw new Error("このユーザー名はすでに登録されています");
    }

    const uid = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const user = {
      uid,
      email: safeEmail,
      username: safeUsername,
      displayName: safeUsername,
      provider: "password",
      providerData: [{ providerId: "password" }],
      createdAt: new Date(),
      userId: `SH-${String(Object.keys(users).length + 1).padStart(6, "0")}`,
    };

    try {
      if (useRemoteBackend && auth && typeof auth.createUserWithEmailAndPassword === "function") {
        const firebaseUser = await auth.createUserWithEmailAndPassword(safeEmail, password);
        const userData = firebaseUser.user;
        const firebaseProfile = await ensureUserProfile(userData, {
          username: safeUsername,
          email: safeEmail,
          provider: "password",
        });
        setCurrentUser({ ...userData, ...firebaseProfile });
        return { user: userData, profile: firebaseProfile };
      }
    } catch (error) {
      console.warn("Firebase registration failed; using local storage fallback.", error);
    }

    if (useRemoteBackend) {
      throw new Error("Firebaseへの登録に失敗しました");
    }

    const profile = await ensureUserProfile(user, {
      username: safeUsername,
      email: safeEmail,
      provider: "password",
    });
    users[user.uid] = { ...user, ...profile };
    writeStorage(STORAGE_KEYS.users, users);
    setCurrentUser({ ...user, ...profile });
    return { user, profile };
  }

  async function loginWithEmail(usernameOrEmail, password) {
    const identifier = String(usernameOrEmail || "").trim();
    const usesEmail = identifier.includes("@");
    const email = usesEmail ? identifier : toEmail(identifier);

    if (useRemoteBackend) {
      try {
        let userCredential;
        if (usesEmail || !auth.signInWithUsername) {
          userCredential = await auth.signInWithEmailAndPassword(email, password);
        } else {
          try {
            userCredential = await auth.signInWithUsername(identifier, password);
          } catch (error) {
            if (!["functions/not-found", "functions/unavailable"].includes(error.code)) throw error;
            userCredential = await auth.signInWithEmailAndPassword(email, password);
          }
        }
        const profileFields = { email: userCredential.user.email || email, provider: "password" };
        if (!usesEmail) profileFields.username = identifier;
        const profile = await ensureUserProfile(userCredential.user, profileFields);
        setCurrentUser({ ...userCredential.user, ...profile });
        return { user: userCredential.user, profile };
      } catch (error) {
        console.warn("Firebase email login failed, falling back to local storage.", error);
      }
    }

    throw new Error("Firebaseに接続できないためログインできません");
  }

  async function loginWithGoogle() {
    if (useRemoteBackend && auth && typeof auth.signInWithPopup === "function") {
      const provider = new window.studyhubFirebase.GoogleAuthProvider();
      try {
        const userCredential = await auth.signInWithPopup(provider);
        const profile = await ensureUserProfile(userCredential.user, {
          provider: "google.com",
        });
        setCurrentUser({ ...userCredential.user, ...profile });
        return { user: userCredential.user, profile };
      } catch (error) {
        if (["auth/popup-blocked", "auth/popup-closed-by-user", "auth/operation-not-supported-in-this-environment"].includes(error.code)
          && typeof auth.signInWithRedirect === "function") {
          await auth.signInWithRedirect(provider);
          return null;
        }
        if (error.code === "auth/operation-not-allowed") {
          throw new Error("FirebaseコンソールでGoogleログインを有効にしてください");
        }
        throw error;
      }
    }

    const uid = `google_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const user = {
      uid,
      email: `google-${Date.now()}@schoolapp.local`,
      username: "Googleユーザー",
      displayName: "Googleユーザー",
      provider: "google.com",
      providerData: [{ providerId: "google.com" }],
      createdAt: new Date(),
    };

    const profile = await ensureUserProfile(user, {
      username: "Googleユーザー",
      email: user.email,
      provider: "google.com",
    });
    setCurrentUser({ ...user, ...profile });
    return { user, profile };
  }

  async function logoutUser() {
    if (useRemoteBackend && auth && typeof auth.signOut === "function") {
      await auth.signOut();
    }
    setCurrentUser(null);
  }

  async function getUserProfile(uid) {
    if (!uid || !useRemoteBackend) return null;
    const snapshot = await db.collection("users").doc(uid).get();
    return snapshot.exists ? snapshot.data() : null;
  }

  function isAdmin(profile) {
    return profile?.role === "admin";
  }

  async function sendUserPasswordReset(email) {
    if (!useRemoteBackend || !auth?.sendPasswordResetEmail) {
      throw new Error("Firebase Authenticationが利用できません");
    }
    return auth.sendPasswordResetEmail(email);
  }

  async function requestPasswordReset(usernameOrEmail) {
    const value = String(usernameOrEmail || "").trim();
    if (!value || !useRemoteBackend) throw new Error("ユーザー名またはメールアドレスを入力してください");
    if (!value.includes("@")) throw new Error("本人確認で登録した学校メールアドレスを入力してください");
    await sendUserPasswordReset(value);
    return value;
  }

  async function importSubjectsFromCsv(rows = []) {
    const normalizedRows = rows
      .filter((subject) => subject && (subject.name || subject.subjectName) && subject.day && Number.isFinite(Number(subject.period)))
      .map((subject) => {
        const name = String(subject.name || subject.subjectName || "").trim();
        const teacher = String(subject.teacher || "").trim();
        const room = String(subject.room || "").trim();
        const floor = Number(subject.floor || 0);
        const day = String(subject.day || "").trim();
        const period = Number(subject.period);

        return {
          name,
          teacher,
          room,
          floor,
          day,
          period,
          updatedAt: new Date(),
        };
      });

    if (!normalizedRows.length) {
      return 0;
    }

    const subjects = getLocalSubjects();
    normalizedRows.forEach((subject) => {
      subjects[subject.name] = {
        ...subject,
        createdAt: new Date(),
      };
    });
    persistLocalSubjects(subjects);
    return normalizedRows.length;
  }

  function observeAuth(callback) {
    callback(getCurrentUser());
    return () => {};
  }

  window.studyhubAuth = {
    auth,
    db,
    toEmail,
    getCurrentUser,
    setCurrentUser,
    getNextUserId,
    ensureUserProfile,
    getUserProfile,
    isAdmin,
    getStorageLimitBytes,
    sendUserPasswordReset,
    requestPasswordReset,
    registerWithEmail,
    loginWithEmail,
    loginWithGoogle,
    logoutUser,
    importSubjectsFromCsv,
    observeAuth,
    getLocalSubjects,
    getLocalClassesForCurrentUser,
    upsertLocalClass,
    deleteLocalClass,
    upsertLocalSubject,
  };

  if (window.studyhubFirebase?.authReady) {
    window.studyhubFirebase.authReady.then((user) => {
      if (user) {
        ensureUserProfile(user, { provider: user.providerData?.[0]?.providerId || "password" })
          .catch((error) => console.warn("Firebase profile sync after auth redirect failed:", error));
      }
    });
  }
})();

