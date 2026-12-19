import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, addDoc, doc, getDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, serverTimestamp, limit, getDocs, writeBatch } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getMessaging, getToken, onMessage, isSupported } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";
import { firebaseConfig } from "./firebase-config.js";
import { cloudinaryConfig } from "./cloudinary-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const PUSH_WORKER_URL = "https://parkir-banjar-notification.hilmanboa02.workers.dev";
// Ganti dengan Web Push certificate key dari Firebase Console > Project settings > Cloud Messaging.
const FCM_VAPID_PUBLIC_KEY = "BOuLF25TLaaO5Gpkpd8MMd4SbGyQtcDtzsiZBuQNZbTv54kWGcRQ6RvaVKOFxmsUq-0qE4a9obnxCIQBhiWvwwo";
let messaging = null, messagingReady = false;
const $ = id => document.getElementById(id);
let currentUser = null, profile = null, records = [], activities = [];
const selectedActivityIds = new Set();
let activeActivityFilter = "masuk", activeItemFilter = "masuk";
// Hak Super Admin harus cocok pada akun Firebase dan profil pengguna.
const isSuperAdmin = () => {
  const email = (currentUser?.email || "").trim().toLowerCase();
  const profileName = String(profile?.name || profile?.displayName || "").trim().toLowerCase();
  return email === "hilman@parkirbanjar.id" && (!profileName || /^hilman(?:\b|$)/.test(profileName));
};
function showAccessDenied(action = "fitur ini") {
  const dlg = $("accessDeniedDialog");
  if (!dlg) { toast("HIHUU TIDAK BISA — Akses hanya untuk Super Admin."); return; }
  $("accessDeniedMessage").textContent = `Maaf, ${action} hanya dapat dilakukan oleh Super Admin PARKIR BANJAR.`;
  if (!dlg.open) dlg.showModal();
}
let stopItems = null, stopActivities = null, editingId = null, editingPhotoUrl = "", activeHandoverId = null, toastTimer = null;
const USERNAMES = { hilman:"Hilman", dadan:"Dadan", feri:"Feri", tri:"Tri", natan:"Natan" };
const LOGIN_EMAIL_DOMAIN = "parkirbanjar.id";
const categoryIcons = { Helm:"⛑", Tas:"▱", Koper:"▣", Kunci:"⚿", Dompet:"▤", HP:"▯", Dokumen:"▧", Lainnya:"□" };
const fmtDate = v => { if (!v) return "-"; const d = v.toDate ? v.toDate() : new Date(v); return Number.isNaN(d.getTime()) ? "-" : d.toLocaleString("id-ID", { dateStyle:"medium", timeStyle:"short" }); };
const safe = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const displayName = () => profile?.name || profile?.displayName || USERNAMES[(currentUser?.email || "").split("@")[0]] || "Admin";
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
function validatePhoto(file, required = false) {
  if (!file) {
    if (required) throw new Error("Silakan ambil atau pilih foto terlebih dahulu.");
    return;
  }
  if (!ALLOWED_PHOTO_TYPES.includes(file.type)) throw new Error("Format foto harus JPG, PNG, atau WEBP.");
  if (file.size > MAX_PHOTO_BYTES) throw new Error("Ukuran foto maksimal 8 MB. Pilih foto yang lebih kecil.");
}
function previewPhoto(inputId, previewId) {
  const input = $(inputId), preview = $(previewId);
  input.addEventListener("change", () => {
    preview.replaceChildren();
    const file = input.files?.[0];
    if (!file) { preview.classList.add("hidden"); return; }
    try { validatePhoto(file, true); }
    catch (err) { input.value = ""; preview.classList.add("hidden"); toast(err.message); return; }
    const img = document.createElement("img");
    img.alt = "Pratinjau foto";
    img.src = URL.createObjectURL(file);
    preview.append(img);
    const caption = document.createElement("span");
    caption.textContent = file.name;
    preview.append(caption);
    preview.classList.remove("hidden");
  });
}
previewPhoto("itemPhoto", "itemPhotoPreview");
previewPhoto("handoverPhoto", "handoverPhotoPreview");
function setupPhotoPicker(targetId, cameraButtonId, galleryButtonId, cameraInputId, galleryInputId) {
  const target = $(targetId), cameraInput = $(cameraInputId), galleryInput = $(galleryInputId);
  const transferFile = source => {
    const file = source.files?.[0];
    if (!file) return;
    try { validatePhoto(file, true); }
    catch (err) { source.value = ""; toast(err.message); return; }
    const transfer = new DataTransfer();
    transfer.items.add(file);
    target.files = transfer.files;
    target.dispatchEvent(new Event("change", { bubbles:true }));
  };
  $(cameraButtonId).addEventListener("click", () => cameraInput.click());
  $(galleryButtonId).addEventListener("click", () => galleryInput.click());
  cameraInput.addEventListener("change", () => transferFile(cameraInput));
  galleryInput.addEventListener("change", () => transferFile(galleryInput));
}
setupPhotoPicker("itemPhoto", "itemPhotoCamera", "itemPhotoGallery", "itemPhotoCameraInput", "itemPhotoGalleryInput");
setupPhotoPicker("handoverPhoto", "handoverPhotoCamera", "handoverPhotoGallery", "handoverPhotoCameraInput", "handoverPhotoGalleryInput");
async function uploadPhoto(file, folder) {
  validatePhoto(file, true);
  if (!cloudinaryConfig.cloudName || !cloudinaryConfig.uploadPreset) throw new Error("Konfigurasi Cloudinary belum lengkap.");
  const body = new FormData();
  body.append("file", file);
  body.append("upload_preset", cloudinaryConfig.uploadPreset);
  body.append("asset_folder", folder);
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinaryConfig.cloudName)}/image/upload`;
  const response = await fetch(endpoint, { method:"POST", body });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Cloudinary upload error:", result);
    const detail = result.error?.message || `HTTP ${response.status}`;
    if (/preset/i.test(detail)) throw new Error(`Upload Preset Cloudinary tidak ditemukan atau bukan Unsigned. Periksa cloudinary-config.js (${cloudinaryConfig.uploadPreset}).`);
    throw new Error(`Upload foto gagal: ${detail}`);
  }
  if (!result.secure_url || !result.public_id) throw new Error("Cloudinary tidak mengembalikan alamat foto yang valid.");
  return { url:result.secure_url, publicId:result.public_id };
}
function photoMarkup(url, label) {
  if (!url) return "";
  return `<div class="detail-photo"><small>${label}</small><a href="${safe(url)}" target="_blank" rel="noopener"><img src="${safe(url)}" alt="${label}" loading="lazy"></a></div>`;
}

function toast(msg) { $("toast").textContent = msg; $("toast").classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2800); }
// Progressive Web App: install prompt and offline app-shell cache.
let deferredInstallPrompt = null;
const installButton = $("installAppBtn");
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installButton.hidden = false;
});
installButton?.addEventListener("click", async () => {
  if (!deferredInstallPrompt) {
    toast("Untuk memasang, buka menu browser ⋮ lalu pilih 'Instal aplikasi' atau 'Tambahkan ke layar utama'.");
    return;
  }
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installButton.hidden = true;
  toast("PARKIR BANJAR berhasil dipasang.");
});
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(err => console.warn("Service worker:", err)));
}

async function getMessagingInstance() {
  if (messagingReady) return messaging;
  messagingReady = true;
  try { if (await isSupported()) messaging = getMessaging(app); }
  catch (err) { console.warn("Firebase Messaging tidak didukung:", err); }
  return messaging;
}
async function registerPushToken() {
  if (!currentUser || !("Notification" in window) || !("serviceWorker" in navigator)) throw new Error("Browser ini belum mendukung notifikasi web.");
  if (!FCM_VAPID_PUBLIC_KEY || FCM_VAPID_PUBLIC_KEY.includes("PASTE_")) throw new Error("VAPID public key Firebase belum dipasang. Ambil dari Firebase Console > Project settings > Cloud Messaging.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Izin notifikasi belum diberikan. Aktifkan izin notifikasi untuk situs ini di pengaturan browser.");
  await navigator.serviceWorker.register("./service-worker.js");
  const swReg = await navigator.serviceWorker.ready;
  if (!swReg.active) throw new Error("Service Worker belum aktif. Muat ulang halaman lalu coba lagi.");
  const m = await getMessagingInstance();
  if (!m) throw new Error("Firebase Messaging tidak tersedia di browser ini.");
  const token = await getToken(m, { vapidKey:FCM_VAPID_PUBLIC_KEY, serviceWorkerRegistration:swReg });
  if (!token) throw new Error("Token notifikasi belum berhasil dibuat.");
  const idToken = await currentUser.getIdToken();
  const response = await fetch(`${PUSH_WORKER_URL}/register`, { method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${idToken}` }, body:JSON.stringify({ token }) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Pendaftaran notifikasi gagal (HTTP ${response.status}).`);
  toast("Notifikasi berhasil diaktifkan di perangkat ini.");
  return true;
}
async function notifyAll(title, body, url = "./") {
  try {
    if (!currentUser) return;
    const idToken = await currentUser.getIdToken();
    const response = await fetch(`${PUSH_WORKER_URL}/notify`, { method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${idToken}` }, body:JSON.stringify({ title, body, url }) });
    if (!response.ok) console.warn("Notifikasi tidak terkirim:", await response.text());
  } catch (err) { console.warn("Notifikasi dilewati:", err); }
}
async function listenForegroundMessages() {
  const m = await getMessagingInstance();
  if (m) onMessage(m, payload => toast(payload.notification?.body || "Ada pembaruan PARKIR BANJAR."));
}
function setBusy(btn, busy, label = "Menyimpan...") { if (!btn) return; btn.disabled = busy; btn.dataset.old ??= btn.textContent; btn.textContent = busy ? label : btn.dataset.old; }
function openDialog(id) { $(id).showModal(); }
function closeDialog(id) { $(id).close(); }
document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => closeDialog(b.dataset.close)));
$("year").textContent = new Date().getFullYear();
$("todayLabel").textContent = new Date().toLocaleDateString("id-ID", { weekday:"long", day:"numeric", month:"long", year:"numeric" }).toUpperCase();
$("dateChip").textContent = new Date().toLocaleDateString("id-ID", { day:"numeric", month:"long", year:"numeric" });

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault(); $("loginError").textContent = ""; const btn = e.submitter; setBusy(btn, true, "Memeriksa...");
  try {
    const username = $("username").value.trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(USERNAMES, username)) throw new Error("Username tidak terdaftar. Gunakan hilman, dadan, feri, tri, atau natan.");
    await signInWithEmailAndPassword(auth, `${username}@${LOGIN_EMAIL_DOMAIN}`, $("password").value);
  } catch (err) { $("loginError").textContent = authMessage(err); }
  finally { setBusy(btn, false); }
});
$("logoutBtn").addEventListener("click", () => signOut(auth));
$("enableNotificationsBtn")?.addEventListener("click", async () => { const b = $("enableNotificationsBtn"); setBusy(b, true, "Mengaktifkan..."); try { await registerPushToken(); } catch (err) { toast(err.message || "Gagal mengaktifkan notifikasi."); } finally { setBusy(b, false); } });
$("mobileLogoutBtn").addEventListener("click", async () => {
  const button = $("mobileLogoutBtn"); button.disabled = true; button.textContent = "Keluar...";
  try { await signOut(auth); } finally { button.disabled = false; button.textContent = "↪ Keluar"; }
});
function authMessage(e) {
  if (e.code === "auth/invalid-api-key") return "API Key Firebase tidak valid. Periksa firebase-config.js dengan konfigurasi Web App dari Firebase Console.";
  if (e.code === "auth/invalid-credential" || e.code === "auth/wrong-password") return "Username atau password salah. Periksa kembali akun Firebase Authentication.";
  if (e.code === "auth/user-not-found") return "Akun belum terdaftar di Firebase Authentication.";
  if (e.code === "auth/too-many-requests") return "Terlalu banyak percobaan. Coba beberapa saat lagi.";
  if (e.code === "auth/network-request-failed") return "Koneksi internet bermasalah. Periksa jaringan lalu coba lagi.";
  return e.message || "Gagal masuk.";
}

// Firebase memulihkan sesi yang masih aktif. Tampilkan layar pemeriksaan dahulu
// agar form login tidak bisa disentuh sebelum status sesi diketahui.
function finishAuthCheck() { $("authLoading").classList.add("hidden"); }
onAuthStateChanged(auth, async user => {
  stopItems?.(); stopActivities?.(); stopItems = stopActivities = null;
  currentUser = user; profile = null;
  if (!user) {
    $("authScreen").classList.remove("hidden");
    $("appShell").classList.add("hidden");
    finishAuthCheck();
    return;
  }
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (!snap.exists() || snap.data().active !== true || snap.data().role !== "admin") {
      await signOut(auth);
      $("loginError").textContent = "Profil admin belum aktif. Periksa dokumen users dengan Document ID UID akun ini, role admin, dan active true.";
      return;
    }
    profile = { ...snap.data(), uid:user.uid };
    $("authScreen").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    const name = displayName();
    $("sideUser").textContent = name;
    $("sideRole").textContent = "Administrator";
    $("userInitial").textContent = name.charAt(0).toUpperCase();
    subscribeRecords(); subscribeActivities(); listenForegroundMessages();
  } catch (err) {
    console.error(err);
    toast("Gagal memuat profil. Periksa Firestore Rules dan konfigurasi Firebase.");
    await signOut(auth);
  } finally {
    finishAuthCheck();
  }
});

function subscribeRecords() {
  const q = query(collection(db, "items"), orderBy("createdAt", "desc"));
  stopItems = onSnapshot(q, snap => { records = snap.docs.map(d => ({ id:d.id, ...d.data() })); renderStats(); renderRecent(); renderTable(); renderActivities(); }, err => { console.error(err); toast("Tidak dapat membaca data barang. Periksa Firestore Rules."); });
}
function subscribeActivities() {
  const q = query(collection(db, "activity_logs"), orderBy("createdAt", "desc"));
  stopActivities = onSnapshot(q, snap => { activities = snap.docs.map(d => ({ id:d.id, ...d.data() }));
    for (const id of [...selectedActivityIds]) if (!activities.some(a => a.id === id)) selectedActivityIds.delete(id);
    renderActivities(); }, err => { console.error(err); $("activityList").innerHTML = '<div class="empty-state">Riwayat belum dapat dimuat. Periksa Rules Firestore.</div>'; });
}
async function logActivity(action, item, detail = "") {
  try { await addDoc(collection(db, "activity_logs"), { action, itemCode:item?.code || "-", itemName:item?.name || "-", detail, userUid:currentUser.uid, userName:displayName(), createdAt:serverTimestamp() }); }
  catch (err) { console.warn("Log aktivitas gagal disimpan:", err); }
}
function renderStats() {
  const today = records.filter(r => { const d = r.createdAt?.toDate ? r.createdAt.toDate() : new Date(r.createdAt); return d.toDateString() === new Date().toDateString(); });
  $("statTotal").textContent = records.length;
  $("statPending").textContent = records.filter(r => r.status !== "Diambil").length;
  $("statReturned").textContent = records.filter(r => r.status === "Diambil").length;
  $("statToday").textContent = today.length;
  $("navCount").textContent = records.filter(r => r.status !== "Diambil").length;
}
function itemImage(r) { return r.photoUrl ? `<div class="item-thumb photo-thumb"><img src="${safe(r.photoUrl)}" alt="Foto ${safe(r.name)}" loading="lazy"></div>` : `<div class="item-thumb">${categoryIcons[r.category] || "□"}</div>`; }
function renderRecent() {
  const list = records.slice(0, 6);
  $("recentList").innerHTML = list.length ? list.map(r => `<div class="recent-row">${itemImage(r)}<div class="item-main"><b>${safe(r.name)}</b><small>${safe(r.code || "")} · ${safe(r.category)}</small></div><div class="recent-meta">${fmtDate(r.createdAt)}</div><div class="recent-meta">${safe(r.officerName || "-")}</div><div><span class="status ${r.status === "Diambil" ? "done" : "pending"}">${r.status === "Diambil" ? "Sudah diambil" : "Disimpan"}</span></div></div>`).join("") : '<div class="empty-state">Belum ada data barang.</div>';
}
function dateValue(v) {
  if (!v) return null;
  const d = v.toDate ? v.toDate() : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
function activityAgeDays(record) {
  const d = dateValue(record.createdAt);
  return d ? Math.floor((Date.now() - d.getTime()) / 86400000) : 0;
}
function renderActivities() {
  const masuk = activities.filter(a => a.action === "BARANG_MASUK");
  const terima = activities.filter(a => a.action === "SERAH_TERIMA");
  const lama = records.filter(r => r.status !== "Diambil" && activityAgeDays(r) >= 7);
  $("activityCountMasuk").textContent = masuk.length;
  $("activityCountTerima").textContent = terima.length;
  $("activityCountLama").textContent = lama.length;
  document.querySelectorAll("[data-activity-filter]").forEach(btn => {
    const active = btn.dataset.activityFilter === activeActivityFilter;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  const hints = {
    masuk:"Barang yang baru dicatat masuk ke sistem.",
    terima:"Riwayat barang yang sudah diserahkan kepada penerima.",
    lama:"Barang yang masih tersimpan dan sudah berusia 7 hari atau lebih. Segera lakukan pengecekan."
  };
  $("activityCategoryHint").textContent = hints[activeActivityFilter];
  const toolbar = $("activityManage");
  if (toolbar) toolbar.classList.toggle("hidden", !isSuperAdmin() || activeActivityFilter === "lama");
  if (activeActivityFilter === "lama") {
    const sorted = [...lama].sort((a,b) => activityAgeDays(b)-activityAgeDays(a));
    $("activityList").innerHTML = sorted.length ? sorted.map(r => `<article class="activity-card overdue-card">
      <div class="activity-card-top"><span class="activity-pill overdue-pill">Perlu perhatian</span><span class="activity-age">${activityAgeDays(r)} hari tersimpan</span></div>
      <div class="activity-card-main"><div class="activity-icon overdue-icon">!</div><div class="activity-copy"><b>${safe(r.name || "Barang tanpa nama")}</b><small>${safe(r.code || "-")} · ${safe(r.category || "Lainnya")} · ${safe(r.type || r.itemType || "Barang")}</small><small>Petugas: ${safe(r.officerName || "-")} · ${safe(r.location || "Lokasi tidak dicatat")}</small></div></div>
      <div class="activity-card-foot"><span>Dicatat ${fmtDate(r.createdAt)}</span><span class="status pending">${safe(r.status || "Disimpan")}</span></div>
    </article>`).join("") : '<div class="empty-state">Tidak ada barang yang tersimpan lebih dari 7 hari. Mantap!</div>';
    return;
  }
  const selected = activeActivityFilter === "masuk" ? masuk : terima;
  if (isSuperAdmin() && $("activitySelectAll")) {
    const visibleIds = selected.map(a => a.id);
    $("activitySelectAll").checked = visibleIds.length > 0 && visibleIds.every(id => selectedActivityIds.has(id));
    $("activitySelectedCount").textContent = `${visibleIds.filter(id => selectedActivityIds.has(id)).length} dipilih dari ${visibleIds.length} aktivitas`;
    $("deleteSelectedActivities").disabled = visibleIds.filter(id => selectedActivityIds.has(id)).length === 0;
  }
  const isTerima = activeActivityFilter === "terima";
  $("activityList").innerHTML = selected.length ? selected.map(a => `<article class="activity-card">
    <div class="activity-card-top"><span class="activity-pill ${isTerima ? "terima-pill" : "masuk-pill"}">${isTerima ? "Barang diterima / diserahkan" : "Barang masuk"}</span><span class="activity-time">${fmtDate(a.createdAt)}</span></div>
    <div class="activity-card-main">
      ${isSuperAdmin() ? `<label class="activity-select"><input type="checkbox" data-activity-select="${safe(a.id)}" ${selectedActivityIds.has(a.id) ? "checked" : ""} aria-label="Pilih aktivitas"></label>` : ""}
      <div class="activity-icon ${isTerima ? "terima-icon" : "masuk-icon"}">${isTerima ? "✓" : "+"}</div>
      <div class="activity-copy"><b>${safe(a.itemName || "Barang tanpa nama")}</b><small>${safe(a.itemCode || "-")}</small><small>Petugas: ${safe(a.userName || "Admin")}</small>${a.detail ? `<p>${safe(a.detail)}</p>` : ""}</div>
    </div>
  </article>`).join("") : `<div class="empty-state">Belum ada riwayat ${isTerima ? "serah terima" : "barang masuk"}.</div>`;
  $("activityList").querySelectorAll("[data-activity-select]").forEach(input => input.addEventListener("change", () => {
    if (input.checked) selectedActivityIds.add(input.dataset.activitySelect); else selectedActivityIds.delete(input.dataset.activitySelect);
    renderActivities();
  }));
}
document.querySelectorAll("[data-activity-filter]").forEach(btn => btn.addEventListener("click", () => {
  activeActivityFilter = btn.dataset.activityFilter;
  renderActivities();
}));
async function deleteActivityDocuments(ids) {
  // Firestore batch maksimal 500 operasi; pecah agar aman untuk riwayat panjang.
  for (let i = 0; i < ids.length; i += 450) {
    const batch = writeBatch(db);
    ids.slice(i, i + 450).forEach(id => batch.delete(doc(db, "activity_logs", id)));
    await batch.commit();
  }
}
if ($("activitySelectAll")) $("activitySelectAll").addEventListener("change", () => {
  if (!isSuperAdmin()) return;
  const visible = activities.filter(a => activeActivityFilter === "masuk" ? a.action === "BARANG_MASUK" : a.action === "SERAH_TERIMA");
  if ($("activitySelectAll").checked) visible.forEach(a => selectedActivityIds.add(a.id));
  else visible.forEach(a => selectedActivityIds.delete(a.id));
  renderActivities();
});
if ($("deleteSelectedActivities")) $("deleteSelectedActivities").addEventListener("click", async () => {
  if (!isSuperAdmin()) return showAccessDenied("menghapus riwayat aktivitas");
  const ids = [...selectedActivityIds];
  if (!ids.length) return toast("Pilih aktivitas yang ingin dihapus.");
  if (!confirm(`Hapus ${ids.length} aktivitas terpilih? Data barang tidak akan terhapus.`)) return;
  try {
    await deleteActivityDocuments(ids);
    selectedActivityIds.clear();
    toast(`${ids.length} aktivitas berhasil dihapus. Data barang tetap aman.`);
  } catch (err) { console.error(err); toast("Gagal menghapus aktivitas. Periksa Firestore Rules."); }
});
if ($("deleteAllActivities")) $("deleteAllActivities").addEventListener("click", async () => {
  if (!isSuperAdmin()) return showAccessDenied("menghapus riwayat aktivitas");
  if (!activities.length) return toast("Tidak ada aktivitas untuk dihapus.");
  if (!confirm(`PERINGATAN: Hapus SEMUA ${activities.length} aktivitas? Data barang dan foto tetap aman. Tindakan ini tidak bisa dibatalkan.`)) return;
  if (prompt('Ketik HAPUS untuk mengonfirmasi penghapusan seluruh riwayat aktivitas:') !== "HAPUS") return toast("Penghapusan dibatalkan.");
  try {
    const snap = await getDocs(collection(db, "activity_logs"));
    const ids = snap.docs.map(d => d.id);
    await deleteActivityDocuments(ids);
    selectedActivityIds.clear();
    toast(`Berhasil menghapus ${ids.length} aktivitas. Data barang tetap aman.`);
  } catch (err) { console.error(err); toast("Gagal menghapus semua aktivitas. Periksa Firestore Rules."); }
});
function itemMatchesCategory(r) {
  const age = activityAgeDays(r);
  if (activeItemFilter === "terima") return r.status === "Diambil";
  if (activeItemFilter === "lama") return r.status !== "Diambil" && age >= 7;
  return r.status !== "Diambil" && age < 7;
}
function filtered() {
  const term = $("searchInput").value.toLowerCase().trim(), type = $("typeFilter").value, cat = $("categoryFilter").value, status = $("statusFilter").value;
  return records.filter(r => itemMatchesCategory(r) && (!term || [r.name, r.ownerName, r.code, r.description, r.location, r.notes, r.receiverName].join(" ").toLowerCase().includes(term)) && (!type || r.type === type) && (!cat || r.category === cat) && (!status || r.status === status));
}
function renderTable() {
  const masukCount = records.filter(r => r.status !== "Diambil" && activityAgeDays(r) < 7).length;
  const terimaCount = records.filter(r => r.status === "Diambil").length;
  const lamaCount = records.filter(r => r.status !== "Diambil" && activityAgeDays(r) >= 7).length;
  $("itemCountMasuk").textContent = masukCount; $("itemCountTerima").textContent = terimaCount; $("itemCountLama").textContent = lamaCount;
  document.querySelectorAll("[data-item-filter]").forEach(btn => { const active = btn.dataset.itemFilter === activeItemFilter; btn.classList.toggle("active", active); btn.setAttribute("aria-selected", String(active)); });
  const hints = {masuk:"Barang yang baru dicatat dan masih tersimpan kurang dari 7 hari.",terima:"Barang yang sudah diterima atau diserahkan kepada pemilik.",lama:"Barang yang masih tersimpan selama 7 hari atau lebih. Perlu perhatian petugas."};
  $("itemCategoryHint").textContent = hints[activeItemFilter];
  const data = filtered();
  $("itemsBody").innerHTML = data.map(r => { const personLabel = r.type === "Tertinggal" ? "Temuan" : "Atas nama"; const personValue = r.type === "Tertinggal" ? (r.ownerName || "Barang temuan") : (r.ownerName || "Belum diisi"); return `<tr><td><div class="table-item">${itemImage(r)}<div><b>${safe(r.name)}</b><small>${safe(r.code || "")}</small><small class="item-owner"><strong>${personLabel}:</strong> ${safe(personValue)}</small></div></div></td><td><div class="type-tag"><b>${safe(r.type)}</b>${safe(r.category)}</div></td><td>${fmtDate(r.createdAt)}</td><td>${safe(r.officerName || "-")}</td><td><span class="status ${r.status === "Diambil" ? "done" : "pending"}">${r.status === "Diambil" ? "Sudah diambil" : "Disimpan"}</span></td><td><button class="action-btn" data-detail="${safe(r.id)}">Detail</button></td></tr>`; }).join("");
  $("emptyItems").classList.toggle("hidden", data.length !== 0); if (!data.length) $("itemsBody").innerHTML = "";
  $("itemsBody").querySelectorAll("[data-detail]").forEach(b => b.addEventListener("click", () => showDetail(b.dataset.detail)));
}
document.querySelectorAll("[data-item-filter]").forEach(btn => btn.addEventListener("click", () => { activeItemFilter = btn.dataset.itemFilter; renderTable(); }));
["searchInput", "typeFilter", "categoryFilter", "statusFilter"].forEach(id => $(id).addEventListener(id === "searchInput" ? "input" : "change", renderTable));
function goPage(page) {
  for (const id of ["dashboard", "items", "activity"]) $(id + "Page").classList.toggle("hidden", page !== id);
  $("pageTitle").textContent = page === "dashboard" ? "Dashboard" : page === "items" ? "Data Barang" : "Riwayat Aktivitas";
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.page === page));
}
document.querySelectorAll(".nav-link").forEach(b => b.addEventListener("click", () => goPage(b.dataset.page)));
document.querySelectorAll("[data-goto]").forEach(b => b.addEventListener("click", () => goPage(b.dataset.goto)));
function resetItemForm() {
  editingId = null; editingPhotoUrl = "";
  ["itemType","itemCategory","itemName","ownerName","itemLocation","itemDescription","itemNotes","itemPhoto"].forEach(id => $(id).closest("label")?.classList.remove("hidden"));
  $("limitedEditNotice")?.classList.add("hidden");
  $("itemForm").reset(); $("itemPhotoPreview").replaceChildren(); $("itemPhotoPreview").classList.add("hidden");
  $("itemDialogTitle").textContent = "Catat barang baru"; $("itemError").textContent = "";
  $("itemPhoto").required = false;
}
function showNewItem() { resetItemForm(); openDialog("itemDialog"); }
$("addBtn").addEventListener("click", showNewItem); $("topAddBtn").addEventListener("click", showNewItem);
function makeCode() { const d = new Date(), date = [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join(""); return `PB-${date}-${Math.random().toString(36).slice(2,6).toUpperCase()}`; }

$("itemForm").addEventListener("submit", async e => {
  e.preventDefault(); const btn = $("saveItemBtn"); $("itemError").textContent = "";
  if (editingId && !currentUser) return showAccessDenied("menyimpan perubahan");
  const data = { type:$("itemType").value, category:$("itemCategory").value, name:$("itemName").value.trim(), ownerName:$("ownerName").value.trim(), location:$("itemLocation").value.trim(), description:$("itemDescription").value.trim(), notes:$("itemNotes").value.trim() };
  if (!data.category) { $("itemError").textContent = "Pilih kategori barang."; return; }
  try {
    setBusy(btn, true, "Mengunggah foto...");
    const selectedPhoto = $("itemPhoto").files?.[0];
    validatePhoto(selectedPhoto, !editingId && !editingPhotoUrl);
    let photoData = editingPhotoUrl ? { photoUrl:editingPhotoUrl } : {};
    if (selectedPhoto) {
      const uploaded = await uploadPhoto(selectedPhoto, "parkir-banjar/barang-masuk");
      photoData = { photoUrl:uploaded.url, photoPublicId:uploaded.publicId };
    }
    if (editingId) {
      const old = records.find(r => r.id === editingId);
      const updateData = isSuperAdmin()
        ? { ...data, ...photoData, updatedAt:serverTimestamp(), updatedBy:currentUser.uid }
        : { type:data.type, notes:data.notes, updatedAt:serverTimestamp(), updatedBy:currentUser.uid };
      await updateDoc(doc(db, "items", editingId), updateData);
      await logActivity("EDIT", { ...old, ...updateData }, isSuperAdmin() ? "Data barang diperbarui oleh Super Admin" : "Jenis pencatatan dan keterangan tambahan diperbarui");
    } else {
      const item = { ...data, ...photoData, code:makeCode(), status:"Disimpan", createdAt:serverTimestamp(), updatedAt:serverTimestamp(), officerUid:currentUser.uid, officerName:displayName(), receiverName:"", handoverAt:null, createdBy:currentUser.uid };
      const ref = await addDoc(collection(db, "items"), item);
      await logActivity("BARANG_MASUK", item, "Catatan barang baru dibuat");
      await notifyAll("Barang baru dicatat", `${item.name} · ${item.code}`);
    }
    closeDialog("itemDialog"); toast(editingId ? "Data barang diperbarui." : "Barang berhasil dicatat.");
  } catch (err) { console.error(err); $("itemError").textContent = err.message || "Gagal menyimpan data."; }
  finally { setBusy(btn, false); }
});
function showDetail(id) {
  const r = records.find(x => x.id === id); if (!r) return;
  $("detailTitle").textContent = r.name;
  $("detailContent").innerHTML = `<div class="detail-grid"><div class="detail-cell"><small>Kode pencatatan</small><b>${safe(r.code)}</b></div><div class="detail-cell"><small>Status</small><b>${r.status === "Diambil" ? "Sudah diambil" : "Belum diambil"}</b></div><div class="detail-cell"><small>Jenis</small><b>${safe(r.type)}</b></div><div class="detail-cell"><small>Kategori</small><b>${safe(r.category)}</b></div><div class="detail-cell"><small>Tanggal masuk</small><b>${fmtDate(r.createdAt)}</b></div><div class="detail-cell"><small>Petugas</small><b>${safe(r.officerName || "-")}</b></div><div class="detail-cell"><small>Atas nama / pemilik barang</small><b>${safe(r.ownerName || "-")}</b></div><div class="detail-cell"><small>Lokasi</small><b>${safe(r.location || "-")}</b></div><div class="detail-cell"><small>Warna / ciri-ciri</small><b>${safe(r.description || "-")}</b></div>${r.status === "Diambil" ? `<div class="detail-cell"><small>Diambil oleh</small><b>${safe(r.receiverName || "-")}</b></div><div class="detail-cell"><small>Waktu penyerahan</small><b>${fmtDate(r.handoverAt)}</b></div>` : ""}</div><div class="detail-photos">${photoMarkup(r.photoUrl, "Foto barang saat dicatat")}${photoMarkup(r.handoverPhotoUrl, "Foto bukti saat diambil")}</div><p class="detail-notes">${safe(r.notes || "Tidak ada keterangan tambahan.")}</p>${r.handoverNotes ? `<p class="detail-notes"><b>Catatan penyerahan:</b> ${safe(r.handoverNotes)}</p>` : ""}`;
  const actions = $("detailActions");
  const superAdmin = isSuperAdmin();
  actions.innerHTML = `<button class="btn secondary" id="closeDetail">Tutup</button><button class="btn ${superAdmin ? "danger" : "access-locked"}" id="deleteItem" type="button" ${superAdmin ? "" : 'aria-disabled="true"'}>Hapus data${superAdmin ? "" : " · Terkunci"}</button>${r.status !== "Diambil" ? `<button class="btn secondary" id="editItem">Edit data</button><button class="btn primary" id="handoverItem">Tandai diambil</button>` : ""}`;
  $("closeDetail").onclick = () => closeDialog("detailDialog");
  $("deleteItem").onclick = async () => {
    if (!isSuperAdmin()) return showAccessDenied("menghapus data barang");
    if (!confirm(`Hapus catatan ${r.code} - ${r.name}? Tindakan ini tidak dapat dibatalkan.`)) return;
    try { await deleteDoc(doc(db, "items", r.id)); await logActivity("HAPUS", r, "Catatan dihapus oleh Super Admin"); closeDialog("detailDialog"); toast("Data barang dihapus."); }
    catch (err) { console.error(err); toast("Gagal menghapus. Periksa Firestore Rules."); }
  };
  if (r.status !== "Diambil") {
    $("editItem").onclick = () => { closeDialog("detailDialog"); editItem(r); };
    $("handoverItem").onclick = () => { closeDialog("detailDialog"); openHandover(r); };
  }
  openDialog("detailDialog");
}
function editItem(r) {
  if (!currentUser) return showAccessDenied("mengedit data barang");
  editingId = r.id; editingPhotoUrl = r.photoUrl || ""; $("itemDialogTitle").textContent = isSuperAdmin() ? "Edit data barang" : "Edit data terbatas";
  $("itemForm").reset(); $("itemPhoto").required = false;
  for (const [id,key] of [["itemType","type"],["itemCategory","category"],["itemName","name"],["ownerName","ownerName"],["itemLocation","location"],["itemDescription","description"],["itemNotes","notes"]]) $(id).value = r[key] || "";
  const limited = !isSuperAdmin();
  const fields = ["itemType","itemCategory","itemName","ownerName","itemLocation","itemDescription","itemNotes","itemPhoto"];
  fields.forEach(id => { const el = $(id); const label = el.closest("label"); if (label) label.classList.toggle("hidden", limited && !["itemType","itemNotes"].includes(id)); });
  $("limitedEditNotice")?.classList.toggle("hidden", !limited);
  const preview = $("itemPhotoPreview"); preview.replaceChildren();
  if (!limited && editingPhotoUrl) {
    const img = document.createElement("img"); img.src = editingPhotoUrl; img.alt = "Foto barang saat ini"; preview.append(img);
    const caption = document.createElement("span"); caption.textContent = "Foto saat ini — pilih foto baru untuk mengganti"; preview.append(caption); preview.classList.remove("hidden");
  } else preview.classList.add("hidden");
  $("itemError").textContent = ""; openDialog("itemDialog");
}
function openHandover(r) { activeHandoverId = r.id; $("handoverForm").reset(); $("handoverPhotoPreview").replaceChildren(); $("handoverPhotoPreview").classList.add("hidden"); $("handoverItemName").textContent = `${r.name} · ${r.code}`; $("handoverError").textContent = ""; openDialog("handoverDialog"); }
$("handoverForm").addEventListener("submit", async e => {
  e.preventDefault(); const btn = e.submitter; $("handoverError").textContent = "";
  try {
    setBusy(btn, true, "Mengunggah bukti...");
    const r = records.find(x => x.id === activeHandoverId);
    const receiverName = $("receiverName").value.trim(), handoverNotes = $("handoverNotes").value.trim();
    const handoverFile = $("handoverPhoto").files?.[0];
    validatePhoto(handoverFile, true);
    const handoverPhoto = await uploadPhoto(handoverFile, "parkir-banjar/bukti-pengambilan");
    await updateDoc(doc(db, "items", activeHandoverId), { status:"Diambil", receiverName, handoverNotes, handoverPhotoUrl:handoverPhoto.url, handoverPhotoPublicId:handoverPhoto.publicId, handoverAt:serverTimestamp(), handedOverBy:currentUser.uid, handedOverByName:displayName(), updatedAt:serverTimestamp() });
    await logActivity("SERAH_TERIMA", r, `Diserahkan kepada ${receiverName}`);
    await notifyAll("Barang telah diserahkan", `${r?.name || "Barang"} diserahkan kepada ${receiverName}.`);
    closeDialog("handoverDialog"); toast("Penyerahan barang berhasil dicatat.");
  } catch (err) { console.error(err); $("handoverError").textContent = err.message || "Gagal memperbarui status."; }
  finally { setBusy(btn, false); }
});
$("exportBtn").addEventListener("click", () => {
  const data = filtered(); if (!data.length) { toast("Tidak ada data untuk diekspor."); return; }
  const cols = ["Kode","Nama Barang","Atas Nama","Jenis","Kategori","Lokasi","Ciri-ciri","Keterangan","Tanggal Masuk","Petugas","Status","Penerima","Tanggal Diambil","Foto Barang","Foto Pengambilan"];
  const rows = data.map(r => [r.code,r.name,r.ownerName || "",r.type,r.category,r.location,r.description,r.notes,fmtDate(r.createdAt),r.officerName,r.status,r.receiverName,fmtDate(r.handoverAt),r.photoUrl || "",r.handoverPhotoUrl || ""]);
  const csv = [cols,...rows].map(row => row.map(v => `"${String(v ?? "").replace(/"/g,'""')}"`).join(",")).join("\r\n");
  const blob = new Blob(["\ufeff"+csv], { type:"text/csv;charset=utf-8" }), url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = `laporan-parkir-banjar-${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(url); toast("Laporan CSV berhasil dibuat.");
});
