const emojis = [
  "✈️",
  "🏨",
  "🚃",
  "🚌",
  "🚕",
  "🍽️",
  "☕",
  "🛍️",
  "🏰",
  "📸",
  "🎫",
  "💎",
  "📍",
];
function emoji(s) {
  return (
    s.emoji ??
    (/空港|航空券|飛行機/.test(s.name)
      ? "✈️"
      : /ホテル/.test(s.name)
        ? "🏨"
        : "📍")
  );
}
function emojiField(s) {
  return `<label>絵文字（自由入力・空欄可）<input name="emoji" id="emojiInput" value="${esc(emoji(s))}" maxlength="32"></label><div class="emoji-grid">${emojis.map((e) => `<button type="button" onclick="document.getElementById('emojiInput').value='${e}'">${e}</button>`).join("")}<button type="button" onclick="document.getElementById('emojiInput').value=''">なし</button></div>`;
}
let draftPhoto = "",
  photoToken = 0;
function samplePhoto(kind, n) {
  let palettes = [
    ["#a9c5d8", "#e6d5bd"],
    ["#263c58", "#e6b775"],
    ["#c8c5bc", "#f0e7d9"],
  ];
  let [sky, wall] = palettes[n];
  let art =
    kind === "airport"
      ? '<path d="M20 145H300V190H20Z" fill="#eee"/><path d="M45 120L160 75L275 120V165H45Z" fill="' +
        wall +
        '"/><path d="M55 130H265V150H55Z" fill="#536b7b"/>'
      : kind === "hotel"
        ? '<rect x="45" y="55" width="230" height="145" rx="4" fill="' +
          wall +
          '"/><path d="M65 145H255V185H65Z" fill="#fff"/><rect x="75" y="125" width="75" height="25" rx="8" fill="#fff"/><rect x="170" y="125" width="75" height="25" rx="8" fill="#fff"/>'
        : '<path d="M35 180V100H90V70H135V40H185V70H230V100H285V180Z" fill="' +
          wall +
          '"/><path d="M145 180V115H175V180Z" fill="#777"/>';
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220"><rect width="320" height="220" fill="' +
        sky +
        '"/>' +
        art +
        '<text x="160" y="210" text-anchor="middle" font-size="12" fill="#222">DEMO IMAGE ' +
        (n + 1) +
        "</text></svg>",
    )
  );
}
function kindOf(s) {
  if (s.coverKind) return "spot";
  return /空港|航空|飛行|airport|flight/i.test(s.name) || emoji(s) === "✈️"
    ? "airport"
    : /ホテル|hotel/i.test(s.name) || emoji(s) === "🏨"
      ? "hotel"
      : "spot";
}
function photoFields(s) {
  draftPhoto = s.photo ?? "";
  photoToken++;
  return `<label>代表写真（デモ候補・実際の施設写真ではありません）</label><div id="photoPreview"></div><div class="photo-choice">${[0, 1, 2].map((n) => `<button type="button" data-sample="${n}"><img alt="デモ画像 ${n + 1}" src="${samplePhoto(kindOf(s), n)}">候補 ${n + 1}</button>`).join("")}</div><label>自分の写真<input type="file" accept="image/*" id="pic"></label><label>写真URL（HTTPS）<input id="photoURL" type="url" placeholder="https://..."></label><button type="button" id="useURL">URLを使用</button> <button type="button" id="clearPhoto">写真なし</button><p id="photoStatus" class="muted"></p>`;
}
function bindPhoto(s) {
  let token = photoToken;
  function update() {
    $("photoPreview").innerHTML = draftPhoto
      ? `<img class="photo" alt="代表写真" src="${esc(draftPhoto)}">`
      : "<p>写真なし</p>";
    document
      .querySelectorAll("[data-sample]")
      .forEach((b) =>
        b.classList.toggle(
          "chosen",
          draftPhoto === samplePhoto(kindOf(s), Number(b.dataset.sample)),
        ),
      );
  }
  document.querySelectorAll("[data-sample]").forEach(
    (b) =>
      (b.onclick = () => {
        draftPhoto = samplePhoto(kindOf(s), Number(b.dataset.sample));
        update();
      }),
  );
  $("clearPhoto").onclick = () => {
    draftPhoto = "";
    update();
  };
  $("useURL").onclick = () => {
    let u = $("photoURL").value.trim();
    if (!/^https:\/\//i.test(u)) {
      $("photoStatus").textContent = "HTTPSの画像URLを入力してください";
      return;
    }
    draftPhoto = u;
    update();
  };
  $("pic").onchange = () => {
    let f = $("pic").files[0];
    if (!f) return;
    let img = new Image(),
      url = URL.createObjectURL(f);
    $("photoStatus").textContent = "読み込み中";
    let ok = $("dlg").querySelector("button[value=ok]");
    ok.disabled = true;
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (token !== photoToken || !$("dlg").open || !$("photoStatus")) return;
      let c = document.createElement("canvas"),
        scale = Math.min(1, 900 / Math.max(img.width, img.height));
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      draftPhoto = c.toDataURL("image/jpeg", 0.75);
      $("photoStatus").textContent = "読み込み完了";
      ok.disabled = false;
      update();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      if (token !== photoToken || !$("dlg").open || !$("photoStatus")) return;
      ok.disabled = false;
      $("photoStatus").textContent = "画像を読み込めませんでした";
    };
    img.src = url;
  };
  update();
}
function photoView(s) {
  let src = s.photo ?? "";
  return data.showPhotos !== false && src
    ? `<img class="photo" alt="${esc(s.name)}" src="${esc(src)}" onclick="zoomPhoto(this.src)">`
    : "";
}
function zoomPhoto(src) {
  let d = $("dlg");
  d.innerHTML = `<img style="width:100%;max-height:75vh;object-fit:contain" src="${esc(src)}"><button onclick="document.getElementById('dlg').close()">閉じる</button>`;
  d.showModal();
}
function cover(i = data.selected) {
  let t = data.trips[i],
    s = { name: t.name, photo: t.coverPhoto, coverKind: true };
  modal("旅行のカバー写真", photoFields(s), () => {
    t.coverPhoto = draftPhoto;
  });
  bindPhoto(s);
}
function hero(t) {
  let src = data.showPhotos !== false ? t.coverPhoto : "";
  return `<div class="hero cover-hero ${src ? "has-cover" : ""}">${src ? `<img alt="" src="${esc(src)}" onerror="this.remove()">` : ""}<small>MY JOURNEY</small><h2>${esc(t.name)}</h2><small>${esc(t.start)} — ${esc(t.end)}</small></div>`;
}
