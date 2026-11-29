(function () {
  const { auth, db, storage, storageApi } = window.studyhubFirebase || {};
  const classSelect = document.getElementById("classSelect");
  const classFolderList = document.getElementById("classFolderList");
  const filesSidebar = document.querySelector(".files-sidebar");
  const folderSelect = document.getElementById("folderSelect");
  const createFolderButton = document.getElementById("createFolderButton");
  const fileInput = document.getElementById("fileInput");
  const form = document.getElementById("filesForm");
  const list = document.getElementById("fileList");
  const status = document.getElementById("filesStatus");
  const fileSearch = document.getElementById("fileSearch");
  const fileSort = document.getElementById("fileSort");
  const fileCount = document.getElementById("fileCount");
  const filesEmptyState = document.getElementById("filesEmptyState");
  const filesSearchEmpty = document.getElementById("filesSearchEmpty");
  const filesListViewButton = document.getElementById("filesListView");
  const filesGridViewButton = document.getElementById("filesGridView");
  const requestedSubjectId = new URLSearchParams(window.location.search).get("subjectId") || "";
  const requestedClassId = new URLSearchParams(window.location.search).get("classId") || "";
  const fromClassMenu = new URLSearchParams(window.location.search).get("from") === "class-menu";
  let classes = [];
  let folders = [];
  let fileViewMode = "list";
  const fileViewerModal = document.getElementById("fileViewerModal");
  const fileViewerPanel = document.querySelector(".file-viewer-panel");
  const fileViewerContent = document.getElementById("fileViewerContent");
  const fileViewerClose = document.getElementById("fileViewerClose");
  const fileViewerToolbar = document.getElementById("fileViewerToolbar");
  const fileViewerZoomIn = document.getElementById("fileViewerZoomIn");
   const fileViewerRotateLeft = document.getElementById("fileViewerRotateLeft");
   const fileViewerRotateRight = document.getElementById("fileViewerRotateRight");
   const fileViewerRotateReset = document.getElementById("fileViewerRotateReset");
  const fileViewerFit = document.getElementById("fileViewerFit");
  const fileViewerFullscreen = document.getElementById("fileViewerFullscreen");
  const fileViewerDownload = document.getElementById("fileViewerDownload");
  const fileViewerTitle = document.getElementById("fileViewerTitle");
  const fileViewerMeta = document.getElementById("fileViewerMeta");
  const fileViewerZoomOut = document.getElementById("fileViewerZoomOut");
  const fileViewerZoomReset = document.getElementById("fileViewerZoomReset");
  const uploadSummary = document.getElementById("uploadSummary");
  const selectedClassChip = document.getElementById("selectedClassChip");
  const selectedFolderChip = document.getElementById("selectedFolderChip");
  let currentViewerZoom = 1;
  let currentViewerMedia = null;
   let currentViewerRotation = 0;

  if (fromClassMenu) {
    classFolderList.hidden = true;
    if (filesSidebar) filesSidebar.hidden = true;
    const classField = classSelect.closest("label");
    if (classField) classField.hidden = true;
    showStatus("授業資料を読み込んでいます。");
  }

  function getUser() {
    return auth?.currentUser || null;
  }

  function getTimestamp(value) {
    if (typeof value?.toMillis === "function") return value.toMillis();
    if (typeof value?.seconds === "number") return value.seconds * 1000;
    const timestamp = Date.parse(value || "");
    return Number.isNaN(timestamp) ? 0 : timestamp;
  }

  function applyFileView() {
    const searchTerm = fileSearch.value.trim().toLocaleLowerCase("ja");
    const rows = Array.from(list.querySelectorAll(".file-row"));
    const sortMode = fileSort.value;
    rows.sort((left, right) => {
      if (sortMode === "name") return left.dataset.fileName.localeCompare(right.dataset.fileName, "ja");
      if (sortMode === "size") return Number(right.dataset.fileSize) - Number(left.dataset.fileSize);
      return Number(right.dataset.createdAt) - Number(left.dataset.createdAt);
    });

    let visibleCount = 0;
    rows.forEach((row) => {
      const matches = !searchTerm || row.dataset.searchText.includes(searchTerm);
      row.hidden = !matches;
      if (matches) visibleCount += 1;
      list.appendChild(row);
    });

    list.classList.toggle("grid-view", fileViewMode === "grid");
    list.classList.toggle("list-view", fileViewMode === "list");
    fileCount.textContent = `${visibleCount}件`;
    filesSearchEmpty.hidden = !searchTerm || visibleCount > 0;
    filesListViewButton.classList.toggle("active", fileViewMode === "list");
    filesGridViewButton.classList.toggle("active", fileViewMode === "grid");
    filesListViewButton.setAttribute("aria-pressed", String(fileViewMode === "list"));
    filesGridViewButton.setAttribute("aria-pressed", String(fileViewMode === "grid"));
  }

  function filesPathFor(uid, subjectId, folderId = "root") {
    const basePath = `users/${uid}/subjects/${subjectId}`;
    return folderId === "root" ? `${basePath}/files` : `${basePath}/folders/${folderId}/files`;
  }

  function foldersPathFor(uid, subjectId) {
    return `users/${uid}/subjects/${subjectId}/folders`;
  }

  function showStatus(message) {
    status.textContent = message;
  }

  function refreshUploadSummary() {
    const selectedClass = classes.find((item) => item.id === classSelect.value);
    const selectedFolder = folders.find((folder) => folder.id === (folderSelect.value || "root"));
    const className = selectedClass ? classLabel(selectedClass) : "なし";
    const folderName = selectedFolder ? (selectedFolder.name || selectedFolder.id) : "ルート";
    selectedClassChip.textContent = `授業: ${className}`;
    selectedFolderChip.textContent = `フォルダー: ${folderName}`;
    uploadSummary.textContent = selectedClass ? className : "授業未選択";
  }

  async function updateStorageUsage(uid, deltaBytes) {
    if (!uid || !deltaBytes) return;
    const userRef = db.collection("users").doc(uid);
    const snapshot = await userRef.get();
    if (!snapshot.exists) return;
    const current = Number(snapshot.data().storageUsedBytes || 0);
    await userRef.set({ storageUsedBytes: Math.max(0, current + Number(deltaBytes)) }, { merge: true });
  }

  async function canUploadFiles(user, files) {
    const profile = await db.collection("users").doc(user.uid).get();
    const data = profile.exists ? profile.data() : {};
    const used = Number(data.storageUsedBytes || 0);
    const limit = Number(data.storageLimitBytes || 50 * 1024 * 1024);
    const totalSize = files.reduce((sum, file) => sum + Number(file.size || 0), 0);
    return { allowed: used + totalSize <= limit, used, limit, totalSize };
  }

  function classLabel(item) {
    return `${item.name || "授業"} / ${item.day || "-"}${item.period || "-"}限`;
  }

  async function loadClasses(user) {
    const snapshot = await db.collection("classes").where("ownerUid", "==", user.uid).get();
    classes = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    const subjectIds = new Set(classes.map((item) => item.subjectId).filter(Boolean));
    for (const subjectId of subjectIds) {
      try {
        await db.collection("classMembers").doc(`${subjectId}_${user.uid}`).set({
          subjectId,
          uid: user.uid,
          updatedAt: new Date(),
        }, { merge: true });
      } catch (error) {
        console.warn("Class membership sync failed:", error);
      }
    }
    classSelect.innerHTML = "";
    const uniqueClasses = new Map();
    classes.forEach((item) => {
      const subjectId = item.subjectId || item.id;
      if (!uniqueClasses.has(subjectId)) uniqueClasses.set(subjectId, { ...item, id: subjectId });
    });
    classes = [...uniqueClasses.values()];
    classFolderList.innerHTML = "";
    if (!fromClassMenu) {
      classes.forEach((item) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "class-folder-card";
        button.dataset.subjectId = item.id;
        const name = document.createElement("strong");
        name.textContent = item.name || "授業";
        const schedule = document.createElement("small");
        schedule.textContent = `${item.day || "-"}${item.period || "-"}限`;
        button.append(name, schedule);
        button.addEventListener("click", async () => {
          classSelect.value = item.id;
          document.querySelectorAll(".class-folder-card").forEach((card) => card.classList.remove("active"));
          button.classList.add("active");
          await loadFolders();
          await loadFiles();
        });
        classFolderList.appendChild(button);
      });
      classes.forEach((item) => classSelect.add(new Option(classLabel(item), item.id)));
    }
    const classField = classSelect.closest("label");
    const hideClassPicker = fromClassMenu || requestedSubjectId || requestedClassId;
    classFolderList.hidden = hideClassPicker;
    if (filesSidebar) filesSidebar.hidden = hideClassPicker;
    if (classField) classField.hidden = hideClassPicker;
    if (!classes.length) {
      showStatus("時間割に登録された授業がありません。");
      filesEmptyState.hidden = false;
      filesEmptyState.textContent = "まず時間割に授業を登録してください。";
      applyFileView();
      return;
    }
    const initialSubject = requestedSubjectId || requestedClassId;
    const targetClass = classes.find((item) => item.id === initialSubject || item.subjectId === initialSubject || item.id === requestedClassId);
    const selectedClass = targetClass || classes.find((item) => item.id === classSelect.value) || classes[0];
    if (selectedClass) {
      if (fromClassMenu && !Array.from(classSelect.options).some((option) => option.value === selectedClass.id)) {
        classSelect.add(new Option(classLabel(selectedClass), selectedClass.id));
      }
      classSelect.value = selectedClass.id;
      showStatus(`${selectedClass.name || "授業"}の資料`);
      classFolderList.querySelectorAll(".class-folder-card").forEach((button) => {
        button.classList.toggle("active", button.dataset.subjectId === selectedClass.id);
      });
    }
    await loadFolders();
    await loadFiles();
  }

  function applyViewerZoom(zoom) {
    currentViewerZoom = Math.min(2.5, Math.max(0.6, zoom));
    if (!currentViewerMedia) return;
     currentViewerMedia.style.transform = `scale(${currentViewerZoom}) rotate(${currentViewerRotation}deg)`;
    fileViewerZoomReset.textContent = `${Math.round(currentViewerZoom * 100)}%`;
  }

   function applyViewerRotation(rotation) {
     currentViewerRotation = ((rotation % 360) + 360) % 360;
     if (!currentViewerMedia) return;
     currentViewerMedia.style.transform = `scale(${currentViewerZoom}) rotate(${currentViewerRotation}deg)`;
   }

  function autoOrientViewerMedia() {
    if (!currentViewerMedia || !window.matchMedia("(min-width: 801px)").matches) return;
    const orient = (width, height) => {
      if (width > 0 && height > width && currentViewerRotation === 0) {
        applyViewerRotation(90);
      }
    };
    if (currentViewerMedia.tagName === "IMG") {
      if (currentViewerMedia.complete) {
        orient(currentViewerMedia.naturalWidth, currentViewerMedia.naturalHeight);
      } else {
        currentViewerMedia.addEventListener("load", () => orient(currentViewerMedia.naturalWidth, currentViewerMedia.naturalHeight), { once: true });
      }
    }
    if (currentViewerMedia.tagName === "VIDEO") {
      if (currentViewerMedia.readyState >= 1) {
        orient(currentViewerMedia.videoWidth, currentViewerMedia.videoHeight);
      } else {
        currentViewerMedia.addEventListener("loadedmetadata", () => orient(currentViewerMedia.videoWidth, currentViewerMedia.videoHeight), { once: true });
      }
    }
  }

  function openFileViewer(data) {
    if (!data?.downloadUrl) return;
    const contentType = String(data.contentType || "");
    const fileUrl = data.downloadUrl;
    let content = '<div class="file-meta">この形式はプレビューに対応していないため、別タブで開きます。</div>';
    if (contentType.startsWith("image/")) {
      content = `<img src="${fileUrl}" alt="${data.name || "資料"}" />`;
    } else if (contentType.startsWith("video/")) {
      content = `<video src="${fileUrl}" controls autoplay playsinline></video>`;
    } else if (contentType.includes("pdf") || contentType.includes("text") || contentType.includes("json") || contentType.includes("javascript") || contentType.includes("xml")) {
      content = `<iframe src="${fileUrl}" title="${data.name || "資料"}"></iframe>`;
    }
    fileViewerContent.innerHTML = content;
    currentViewerMedia = fileViewerContent.querySelector("img, video, iframe") || null;
    currentViewerZoom = 1;
    currentViewerRotation = 0;
    fileViewerTitle.textContent = data.name || "資料プレビュー";
    fileViewerMeta.textContent = `${contentType || "形式不明"} / ${Math.ceil(Number(data.size || 0) / 1024)}KB`;
    fileViewerDownload.href = fileUrl;
    if (currentViewerMedia) {
      currentViewerMedia.style.transform = "scale(1)";
      fileViewerToolbar.hidden = false;
      fileViewerZoomReset.textContent = "100%";
      autoOrientViewerMedia();
    } else {
      fileViewerToolbar.hidden = true;
    }
    fileViewerModal.classList.add("visible");
    fileViewerModal.setAttribute("aria-hidden", "false");
  }

  function closeFileViewer() {
    fileViewerModal.classList.remove("visible");
    fileViewerModal.setAttribute("aria-hidden", "true");
    fileViewerContent.innerHTML = "";
    fileViewerToolbar.hidden = true;
    currentViewerMedia = null;
    currentViewerZoom = 1;
    currentViewerRotation = 0;
  }

  async function loadFiles() {
    const user = getUser();
    const subjectId = classSelect.value;
    const folderId = folderSelect.value || "root";
    list.innerHTML = "";
    filesEmptyState.hidden = true;
    filesSearchEmpty.hidden = true;
    if (!user || !subjectId) {
      filesEmptyState.hidden = false;
      filesEmptyState.textContent = "授業を選択すると資料が表示されます。";
      applyFileView();
      return;
    }
    const filesPath = filesPathFor(user.uid, subjectId, folderId);
    const snapshot = await db.collection(filesPath).get();
    if (!snapshot.docs.length) {
      filesEmptyState.hidden = false;
      filesEmptyState.textContent = "この場所には資料がありません。上の「資料を追加」から追加できます。";
      applyFileView();
      return;
    }
    snapshot.docs.forEach((item) => {
      const data = item.data();
      const row = document.createElement("div");
      row.className = "file-row";
      const contentType = String(data.contentType || "");
      const fileName = String(data.name || item.id);
      const info = document.createElement("div");
      info.className = "file-info";
      const name = document.createElement("strong");
      name.textContent = fileName;
      name.title = fileName;
      const metadata = document.createElement("div");
      metadata.className = "file-meta";
      metadata.textContent = `${Math.ceil(Number(data.size || 0) / 1024)}KB / ${contentType || "形式不明"}`;
      info.append(name, metadata);

      let previewWrapper;
      if (contentType.startsWith("image/")) {
        previewWrapper = document.createElement("div");
        previewWrapper.className = "file-preview";
        const image = document.createElement("img");
        image.src = data.downloadUrl || "";
        image.alt = fileName;
        previewWrapper.appendChild(image);
      } else if (contentType.startsWith("video/")) {
        previewWrapper = document.createElement("div");
        previewWrapper.className = "file-preview";
        const video = document.createElement("video");
        video.src = data.downloadUrl || "";
        video.preload = "metadata";
        previewWrapper.appendChild(video);
      } else {
        previewWrapper = document.createElement("span");
        previewWrapper.className = "file-type-icon";
        previewWrapper.textContent = fileName.includes(".") ? fileName.split(".").pop().slice(0, 5) : "FILE";
      }
      const main = document.createElement("div");
      main.className = "file-row-main";
      main.append(previewWrapper, info);
      const actions = document.createElement("div");
      actions.className = "file-actions";
      const open = document.createElement("button");
      open.type = "button";
      open.textContent = "開く";
      open.setAttribute("aria-label", `${fileName}を開く`);
      open.addEventListener("click", () => openFileViewer(data));
      const download = document.createElement("a");
      download.href = data.downloadUrl || "#";
      download.target = "_blank";
      download.rel = "noopener";
      download.textContent = "別タブ";
      download.setAttribute("aria-label", `${fileName}を別タブで開く`);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-file";
      remove.textContent = "削除";
      remove.setAttribute("aria-label", `${fileName}を削除`);
      remove.addEventListener("click", async () => {
        await storageApi.deleteObject(storageApi.ref(storage, data.storagePath));
        await db.collection(filesPath).doc(item.id).delete();
        try {
          await updateStorageUsage(data.uploadedBy, -Number(data.size || 0));
        } catch (usageError) {
          console.warn("Storage usage sync failed after delete:", usageError);
        }
        await loadFiles();
      });
      actions.append(open, download, remove);
      const searchText = `${fileName} ${contentType}`.toLocaleLowerCase("ja");
      row.dataset.searchText = searchText;
      row.dataset.fileName = fileName;
      row.dataset.fileSize = String(Number(data.size || 0));
      row.dataset.createdAt = String(getTimestamp(data.createdAt));
      row.append(main, actions);
      list.appendChild(row);
    });
    applyFileView();
  }

  async function loadFolders() {
    const user = getUser();
    const subjectId = classSelect.value;
    folderSelect.innerHTML = "";
    folderSelect.add(new Option("ルート（未分類）", "root"));
    if (!user || !subjectId) return;
    const snapshot = await db.collection(foldersPathFor(user.uid, subjectId)).get();
    folders = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    folders.forEach((folder) => folderSelect.add(new Option(folder.name || folder.id, folder.id)));
    refreshUploadSummary();
  }

  fileSearch.addEventListener("input", applyFileView);
  fileSort.addEventListener("change", applyFileView);
  filesListViewButton.addEventListener("click", () => { fileViewMode = "list"; applyFileView(); });
  filesGridViewButton.addEventListener("click", () => { fileViewMode = "grid"; applyFileView(); });
  classSelect.addEventListener("change", async () => { await loadFolders(); await loadFiles(); refreshUploadSummary(); });
  folderSelect.addEventListener("change", () => { refreshUploadSummary(); loadFiles(); });
  fileViewerClose.addEventListener("click", closeFileViewer);
  fileViewerZoomIn.addEventListener("click", () => applyViewerZoom(currentViewerZoom + 0.2));
  fileViewerZoomOut.addEventListener("click", () => applyViewerZoom(currentViewerZoom - 0.2));
  fileViewerZoomReset.addEventListener("click", () => applyViewerZoom(1));
   fileViewerRotateLeft.addEventListener("click", () => applyViewerRotation(currentViewerRotation - 90));
   fileViewerRotateRight.addEventListener("click", () => applyViewerRotation(currentViewerRotation + 90));
   fileViewerRotateReset.addEventListener("click", () => applyViewerRotation(0));
  fileViewerFit.addEventListener("click", () => {
    applyViewerZoom(1);
    applyViewerRotation(0);
  });
  fileViewerFullscreen.addEventListener("click", async () => {
    if (!document.fullscreenElement) {
      await fileViewerPanel.requestFullscreen?.();
      fileViewerFullscreen.textContent = "全画面を終了";
    } else {
      await document.exitFullscreen?.();
      fileViewerFullscreen.textContent = "全画面";
    }
  });
  fileViewerModal.addEventListener("click", (event) => {
    if (event.target === fileViewerModal) closeFileViewer();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && fileViewerModal.classList.contains("visible")) {
      closeFileViewer();
    }
  });
  createFolderButton.addEventListener("click", async () => {
    const user = getUser();
    const subjectId = classSelect.value;
    if (!user || !subjectId) return;
    const name = window.prompt("フォルダー名を入力してください");
    if (!name?.trim()) return;
    const folderId = `${Date.now()}_${name}`.replace(/[^a-zA-Z0-9._-]/g, "_");
    try {
      await db.collection(foldersPathFor(user.uid, subjectId)).doc(folderId).set({ name: name.trim(), createdAt: new Date(), createdBy: user.uid });
      await loadFolders();
      folderSelect.value = folderId;
      await loadFiles();
      showStatus("教材フォルダーを作成しました。");
    } catch (error) {
      console.error(error);
      showStatus(error.code === "permission-denied" ? "権限がありません。firestore.rulesを公開してください。" : "フォルダー作成に失敗しました。");
    }
  });
  fileInput.addEventListener("change", () => {
    const selectedFiles = Array.from(fileInput.files || []);
    const names = selectedFiles.slice(0, 3).map((file) => file.name);
    if (selectedFiles.length) {
      uploadSummary.textContent = `${selectedFiles.length}件選択`;
      if (selectedFiles.length > 3) uploadSummary.textContent += ` (${names.join(", ")}, ... )`;
    } else {
      refreshUploadSummary();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = getUser();
    const selectedFiles = Array.from(fileInput.files || []);
    const subjectId = classSelect.value;
    const folderId = folderSelect.value || "root";
    if (!user || !selectedFiles.length || !subjectId) return;
    try {
      const capacity = await canUploadFiles(user, selectedFiles);
      if (!capacity.allowed) {
        showStatus(`容量上限を超えるためアップロードできません。選択合計 ${Math.ceil(capacity.totalSize / 1024 / 1024)}MB / 使用量 ${Math.ceil(capacity.used / 1024 / 1024)}MB / 上限 ${Math.ceil(capacity.limit / 1024 / 1024)}MB`);
        return;
      }
      const filesPath = filesPathFor(user.uid, subjectId, folderId);
      let uploadedCount = 0;
      for (const file of selectedFiles) {
        const fileId = `${Date.now()}_${file.name}`.replace(/[^a-zA-Z0-9._-]/g, "_");
        const storagePath = folderId === "root"
          ? `users/${user.uid}/subjects/${subjectId}/files/${fileId}`
          : `users/${user.uid}/subjects/${subjectId}/folders/${folderId}/files/${fileId}`;
        const storageRef = storageApi.ref(storage, storagePath);
        await storageApi.uploadBytes(storageRef, file, { contentType: file.type || "application/octet-stream" });
        const downloadUrl = await storageApi.getDownloadURL(storageRef);
        await db.collection(filesPath).doc(fileId).set({
          subjectId,
          name: file.name,
          storagePath,
          downloadUrl,
          size: file.size,
          contentType: file.type || "application/octet-stream",
          uploadedBy: user.uid,
          createdAt: new Date(),
        });
        try {
          await updateStorageUsage(user.uid, file.size);
        } catch (usageError) {
          console.warn("Storage usage sync failed after upload:", usageError);
        }
        uploadedCount += 1;
      }
      fileInput.value = "";
      showStatus(`${uploadedCount}件の資料をアップロードしました。`);
      await loadFiles();
    } catch (error) {
      console.error(error);
      showStatus(error.code === "storage/unauthorized" ? "この授業の資料を操作する権限がありません。" : "アップロードに失敗しました。");
    }
  });

  (async () => {
    const user = window.studyhubFirebase?.authReady ? await window.studyhubFirebase.authReady : getUser();
    if (!user) {
      window.location.replace("./index.html");
      return;
    }
    refreshUploadSummary();
    await loadClasses(user);
  })().catch((error) => {
    console.error(error);
    showStatus("資料画面の読み込みに失敗しました。");
  });
})();

