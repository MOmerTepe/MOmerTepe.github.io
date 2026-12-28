(function () {
  'use strict';

  var GITHUB_USERNAME = 'MOmerTepe';
  // New public repos show up on the projects page by themselves.
  // Forks never do, and neither do these (lowercase names).
  var HIDDEN_REPOS = ['openteslacam'];
  var REPO_CACHE_KEY = 'omt-repos-v2';
  var REPO_CACHE_TTL = 10 * 60 * 1000;
  var CONSENT_KEY = 'omt-consent-v1';
  var ANALYTICS_SRC = 'https://gc.zgo.at/count.js';
  var ANALYTICS_ENDPOINT = 'https://omertepe.goatcounter.com/count';

  // Copy style for everything below: short sentences, plain words, one idea
  // at a time, the most useful thing first.
  var LOCAL_PROJECTS = [
    {
      id: 'hexcam',
      name: { en: 'HexCam', tr: 'HexCam' },
      sortYear: 2026,
      sortMonth: 11,
      url: '/projects/hexcam/',
      meta: { en: '2026 · Mac, iPhone, iPad', tr: '2026 · Mac, iPhone, iPad' },
      desc: {
        en: "An app for Tesla dashcam videos. All six cameras play together. Coming soon.",
        tr: "Tesla araç kamerası videoları için bir uygulama. Altı kamera birlikte oynar. Yakında."
      }
    },
    {
      id: 'vr-fullbody-tracking',
      name: { en: 'VR body tracking', tr: 'VR vücut takibi' },
      sortYear: 2026,
      url: '/projects/vr-fullbody-tracking/',
      meta: { en: '2026 · Python · computer vision', tr: '2026 · Python · bilgisayarlı görü' },
      desc: {
        en: "Puts your whole body in VR games. It uses two ordinary cameras.",
        tr: "Tüm vücudunu VR oyunlarına taşır. İki sıradan kamera kullanır."
      }
    },
    {
      id: 'led-boost-converter',
      name: { en: 'LED flashlight', tr: 'LED fener' },
      group: 'uni',
      sortYear: 2025,
      meta: { en: '2025 · electronics', tr: '2025 · elektronik' },
      desc: {
        en: "A flashlight with a power circuit we designed ourselves. The case is 3D printed. Made with a teammate.",
        tr: "Güç devresini kendimiz tasarladığımız bir fener. Kutusu 3B baskı. Bir ekip arkadaşımla yaptım."
      }
    },
    {
      id: 'diabetes-prediction',
      name: { en: 'Diabetes prediction', tr: 'Diyabet tahmini' },
      group: 'uni',
      sortYear: 2024,
      meta: { en: '2024 · Python · machine learning', tr: '2024 · Python · makine öğrenmesi' },
      desc: {
        en: "A model that predicts diabetes. It was right 82% of the time in tests. Made in a team of four.",
        tr: "Diyabeti tahmin eden bir model. Testlerde %82 doğru sonuç verdi. Dört kişilik bir ekiple yaptık."
      }
    },
    {
      id: 'xbox-controller-poc',
      name: { en: 'Game controller', tr: 'Oyun kumandası' },
      group: 'uni',
      sortYear: 2022,
      meta: { en: '2022 · Arduino · C', tr: '2022 · Arduino · C' },
      desc: {
        en: "A homemade controller that works like an Xbox one. The case is 3D printed.",
        tr: "Xbox kumandası gibi çalışan, ev yapımı bir kumanda. Kutusu 3B baskı."
      }
    }
  ];

  // Rows on the home page, each with its color bar (1-4, a place in the palette).
  var FEATURED = [
    { entry: findLocal('hexcam'), bar: 1 },
    { entry: findLocal('vr-fullbody-tracking'), bar: 3 }
  ];

  var strings = {
    en: {
      titleHome: 'Ömer Tepe',
      titleProjects: 'Projects · Ömer Tepe',
      titleResume: 'Resume · Ömer Tepe',
      titleGames: 'Games · Ömer Tepe',
      title404: '404 · Ömer Tepe',
      titleHex: 'HexCam · Ömer Tepe',
      titleVrp: 'VR body tracking · Ömer Tepe',
      tagline: 'Istanbul',
      themeSystem: 'system', themeLight: 'light', themeDark: 'dark',
      navHome: 'home', navProjects: 'projects', navResume: 'resume', navGames: 'games',

      aboutH: 'About',
      aboutP1: 'Electrical and electronics engineering student',
      aboutP2: '@ Istanbul Bilgi University',
      featuredH: 'Projects',
      allProjects: 'all projects →',
      gamesHomeText: 'Two free games to play with friends.',
      gamesBrowse: 'see the games →',
      contactH: 'Contact',
      resumeLabel: 'resume', resumeView: 'view →', resumeDownload: 'download ↓',

      projectsH: 'Projects',
      projectsIntro: "Things I've built.",
      groupPersonal: 'My own',
      groupUni: 'At university',
      noDesc: 'No description yet.',
      writeupLabel: 'read more →',

      resumeH: 'Resume',
      resumeLede: 'Read it here, or download it.',
      resumeDownloadBtn: 'download pdf ↓',
      resumeOpenBtn: 'open in new tab ↗',

      nfMsg: "This page doesn't exist.",
      backHome: 'go to home →',

      demoH: 'Try it',
      whyH: 'Why I made it',
      howH: 'How it works',

      hexLede: 'HexCam is an app for Tesla dashcam videos. All six cameras play together.',
      hexSoon: 'For Mac, iPhone and iPad. Coming soon to the App Store.',
      hexSite: 'go to hexcam.app ↗',
      hexStat1l: 'cameras', hexStat2l: 'timeline', hexStat3l: 'iPhone and iPad too',
      hexDemoCap: 'This is a small demo, not the real app. Drag the timeline, or double-click a camera to make it bigger.',
      hexWhy: 'Tesla saves a separate video for each camera. To check one moment, you open every file and line them up by hand. I had to do that after a small car accident. HexCam does it for you.',
      hexStep1k: 'Open.', hexStep1t: " Plug in your car's USB drive. Pick the TeslaCam folder.",
      hexStep2k: 'Play.', hexStep2t: ' All six cameras stay in sync.',
      hexStep3k: 'Check.', hexStep3t: " See the car's speed, steering, brakes and route next to the video.",
      hexStep4k: 'Save.', hexStep4t: ' Keep only the part you need. Save it as a video to share.',
      hexStep5k: 'Connect.', hexStep5t: ' Send clips from your Mac to iCloud. Watch them on your iPhone or iPad.',
      goodH: 'Good to know',
      hexGood1: 'Watching and saving videos is free. Car data and iCloud are a one-time purchase.',
      hexGood2: 'No account needed. Your videos stay on your device, unless you send them to iCloud.',

      vrpName: 'VR body tracking',
      vrpLede: 'This puts your whole body in VR games. It uses two ordinary cameras.',
      vrpStat1l: 'delay', vrpStat2l: 'body points', vrpStat3l: 'cameras', vrpStat4l: 'graphics card',
      vrpDemoCap: 'Drag to turn the room. The small square shows how sure the system is. A smaller square means more sure. More cameras make it smaller. My own setup uses two.',
      vrpWhy: 'VR only knows where your head and hands are. Games guess the rest. Body trackers fix that, but they can cost more than the headset. One webcam is cheap, but it loses you when you turn around. Two cameras cover most of those gaps.',
      vrpStep1k: 'Set up.', vrpStep1t: ' Tell the system where the cameras are. You only do this once.',
      vrpStep2k: 'Look.', vrpStep2t: ' Each camera finds your body.',
      vrpStep3k: 'Combine.', vrpStep3t: ' The two views become 17 points in 3D.',
      vrpStep4k: 'Smooth.', vrpStep4t: " If one camera can't see you well, the other one counts more.",
      vrpStep5k: 'Play.', vrpStep5t: ' The points go to SteamVR through SlimeVR. Your games already understand them.',
      vrpStatus: "The code isn't public yet.",

      gamesH: 'Games',
      gamesTitle: 'Play with friends.',
      gamesIntro: 'Free. No account.',
      exchangeGenre: 'Board game',
      exchangePlayers: '2–6 players',
      exchangeModes: 'Online or on one device',
      exchangeDesc: 'Buy parts of Istanbul. Trade and build. Be the last one left.',
      exchangePlay: 'Play Istanbul Exchange →',
      secretGenre: 'Bluffing game',
      secretPlayers: '5–10 players',
      secretModes: 'Online or alone with bots',
      secretDesc: 'Everyone gets a secret role. Talk, vote, and find out who is lying.',
      secretPlay: 'Play Secret Hitler →',
      secretCredit: 'Unofficial version. See the credits ↗',
      gamesTogether: 'How to play online',
      gamesStep1: '1. Pick a game',
      gamesStep1Text: 'Check how many players it needs.',
      gamesStep2: '2. Send the link',
      gamesStep2Text: 'Create a room. Send its link to your friends.',
      gamesStep3: '3. Keep your tab open',
      gamesStep3Text: 'If you created the room, closing your tab ends the game.',

      consentText: 'Can I count your visit? It is anonymous. I see things like the page, your country, and the site you came from. No ads. No cookies. Your theme and language stay on this device.',
      consentYes: 'yes, count me',
      consentNo: 'no thanks',
      privacyLink: 'privacy',
      motionOff: 'stop animations',
      motionOn: 'play animations',
      footerLoc: 'Istanbul',
      months: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
    },
    tr: {
      titleHome: 'Ömer Tepe',
      titleProjects: 'Projeler · Ömer Tepe',
      titleResume: 'Özgeçmiş · Ömer Tepe',
      titleGames: 'Oyunlar · Ömer Tepe',
      title404: '404 · Ömer Tepe',
      titleHex: 'HexCam · Ömer Tepe',
      titleVrp: 'VR vücut takibi · Ömer Tepe',
      tagline: 'İstanbul',
      themeSystem: 'sistem', themeLight: 'açık', themeDark: 'koyu',
      navHome: 'ana sayfa', navProjects: 'projeler', navResume: 'özgeçmiş', navGames: 'oyunlar',

      aboutH: 'Hakkında',
      aboutP1: 'Elektrik-elektronik mühendisliği öğrencisi',
      aboutP2: '@ İstanbul Bilgi Üniversitesi',
      featuredH: 'Projeler',
      allProjects: 'tüm projeler →',
      gamesHomeText: 'Arkadaşlarla oynamak için iki ücretsiz oyun.',
      gamesBrowse: 'oyunları gör →',
      contactH: 'İletişim',
      resumeLabel: 'özgeçmiş', resumeView: 'görüntüle →', resumeDownload: 'indir ↓',

      projectsH: 'Projeler',
      projectsIntro: 'Yaptığım şeyler.',
      groupPersonal: 'Kendi projelerim',
      groupUni: 'Üniversitede',
      noDesc: 'Henüz açıklama yok.',
      writeupLabel: 'devamını oku →',

      resumeH: 'Özgeçmiş',
      resumeLede: 'Burada oku ya da indir.',
      resumeDownloadBtn: 'pdf indir ↓',
      resumeOpenBtn: 'yeni sekmede aç ↗',

      nfMsg: 'Böyle bir sayfa yok.',
      backHome: 'ana sayfaya git →',

      demoH: 'Dene',
      whyH: 'Neden yaptım',
      howH: 'Nasıl çalışıyor',

      hexLede: 'HexCam, Tesla araç kamerası videoları için bir uygulama. Altı kamera birlikte oynar.',
      hexSoon: 'Mac, iPhone ve iPad için. Yakında App Store’da.',
      hexSite: 'hexcam.app’e git ↗',
      hexStat1l: 'kamera', hexStat2l: 'zaman çizgisi', hexStat3l: 'iPhone ve iPad de',
      hexDemoCap: 'Bu küçük bir demo, gerçek uygulama değil. Zaman çizgisini sürükle ya da büyütmek için bir kameraya çift tıkla.',
      hexWhy: 'Tesla her kamera için ayrı bir video kaydeder. Tek bir ana bakmak için her dosyayı açıp elle hizalaman gerekir. Küçük bir trafik kazasından sonra bunu yapmak zorunda kaldım. HexCam bunu senin yerine yapar.',
      hexStep1k: 'Aç.', hexStep1t: ' Aracının USB belleğini tak. TeslaCam klasörünü seç.',
      hexStep2k: 'Oynat.', hexStep2t: ' Altı kamera aynı anda ilerler.',
      hexStep3k: 'İncele.', hexStep3t: ' Aracın hızı, direksiyonu, freni ve rotası videonun yanında durur.',
      hexStep4k: 'Kaydet.', hexStep4t: ' Yalnızca gereken kısmı tut. Paylaşmak için video olarak kaydet.',
      hexStep5k: 'Bağlan.', hexStep5t: ' Klipleri Mac’inden iCloud’a gönder. iPhone’unda ya da iPad’inde izle.',
      goodH: 'Bilmen gerekenler',
      hexGood1: 'Video izlemek ve kaydetmek ücretsiz. Araç verisi ve iCloud için bir kez ödeme yapılır.',
      hexGood2: 'Hesap gerekmez. Sen iCloud’a göndermedikçe videoların cihazında kalır.',

      vrpName: 'VR vücut takibi',
      vrpLede: 'Tüm vücudunu VR oyunlarına taşır. İki sıradan kamera kullanır.',
      vrpStat1l: 'gecikme', vrpStat2l: 'vücut noktası', vrpStat3l: 'kamera', vrpStat4l: 'ekran kartı',
      vrpDemoCap: 'Odayı döndürmek için sürükle. Küçük kare, sistemin ne kadar emin olduğunu gösterir. Kare küçükse sistem daha emindir. Kamera eklendikçe kare küçülür. Benim kurulumumda iki kamera var.',
      vrpWhy: 'VR yalnızca başının ve ellerinin yerini bilir. Oyunlar gerisini tahmin eder. Vücut takipçileri bunu çözer ama başlıktan pahalı olabilir. Tek webcam ucuzdur ama arkanı dönünce seni kaybeder. İki kamera bu boşlukların çoğunu kapatır.',
      vrpStep1k: 'Kur.', vrpStep1t: ' Sisteme kameraların yerini göster. Bunu bir kez yaparsın.',
      vrpStep2k: 'Bak.', vrpStep2t: ' Her kamera vücudunu bulur.',
      vrpStep3k: 'Birleştir.', vrpStep3t: ' İki görüntü, 3B’de 17 noktaya dönüşür.',
      vrpStep4k: 'Düzelt.', vrpStep4t: ' Bir kamera seni iyi göremezse diğeri daha çok sayılır.',
      vrpStep5k: 'Oyna.', vrpStep5t: ' Noktalar SlimeVR üzerinden SteamVR’a gider. Oyunların bunları zaten tanır.',
      vrpStatus: 'Kod henüz açık değil.',

      gamesH: 'Oyunlar',
      gamesTitle: 'Arkadaşlarınla oyna.',
      gamesIntro: 'Ücretsiz. Hesap gerekmez.',
      exchangeGenre: 'Kutu oyunu',
      exchangePlayers: '2–6 oyuncu',
      exchangeModes: 'Çevrimiçi veya tek cihazda',
      exchangeDesc: 'İstanbul’un semtlerini satın al. Takas et, inşa et. Ayakta kalan son oyuncu ol.',
      exchangePlay: 'Istanbul Exchange oyna →',
      secretGenre: 'Blöf oyunu',
      secretPlayers: '5–10 oyuncu',
      secretModes: 'Çevrimiçi veya botlarla tek başına',
      secretDesc: 'Herkesin gizli bir rolü var. Konuş, oy ver, kimin yalan söylediğini bul.',
      secretPlay: 'Secret Hitler oyna →',
      secretCredit: 'Resmî olmayan sürüm. Katkılar ↗',
      gamesTogether: 'Çevrimiçi nasıl oynanır',
      gamesStep1: '1. Oyun seç',
      gamesStep1Text: 'Kaç oyuncu gerektiğine bak.',
      gamesStep2: '2. Bağlantıyı gönder',
      gamesStep2Text: 'Bir oda aç. Bağlantısını arkadaşlarına gönder.',
      gamesStep3: '3. Sekmeni açık tut',
      gamesStep3Text: 'Odayı sen açtıysan, sekmeni kapatınca oyun biter.',

      consentText: 'Ziyaretini sayabilir miyim? Bu anonimdir. Sayfa, ülken ve geldiğin site gibi şeyleri görürüm. Reklam yok. Çerez yok. Tema ve dil seçimin bu cihazda kalır.',
      consentYes: 'evet, say',
      consentNo: 'hayır',
      privacyLink: 'gizlilik',
      motionOff: 'animasyonları durdur',
      motionOn: 'animasyonları oynat',
      footerLoc: 'İstanbul',
      months: ['Oca','Şub','Mar','Nis','May','Haz','Tem','Ağu','Eyl','Eki','Kas','Ara']
    }
  };

  var TITLE_KEYS = { home: 'titleHome', projects: 'titleProjects', resume: 'titleResume', games: 'titleGames', '404': 'title404' };

  var page = document.body.getAttribute('data-page') || 'home';

  var state = {
    theme: 'system',
    lang: 'en',
    repos: []
  };

  function $(id) { return document.getElementById(id); }

  function findLocal(id) {
    for (var i = 0; i < LOCAL_PROJECTS.length; i++) {
      if (LOCAL_PROJECTS[i].id === id) return LOCAL_PROJECTS[i];
    }
    return null;
  }

  function applyTheme(theme) {
    document.documentElement.style.colorScheme = theme === 'system' ? 'light dark' : theme;
  }

  // ---- motion: on unless the device asks for less, or the footer switch is off.
  // The head script sets the class before first paint; everything else reads it.
  var root = document.documentElement;
  var lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var darkDevice = window.matchMedia('(prefers-color-scheme: dark)');

  function moving() { return root.classList.contains('move'); }

  function setMotion(on) {
    root.classList.toggle('move', on);
    root.classList.remove('opening', 'opened');
    document.dispatchEvent(new CustomEvent('omt:motion'));
    render();
  }

  // Headings and pictures below the fold sweep in once, when they come into view.
  function initReveal() {
    if (!moving() || !window.IntersectionObserver) return;
    var watch = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        watch.unobserve(e.target);
        e.target.classList.replace('wait', 'sweep');
        e.target.addEventListener('animationend', function () { e.target.classList.remove('sweep'); }, { once: true });
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    document.querySelectorAll('.section-h, .bars, .stats, .demo-box, .game-art, .contact-mail, .resume-embed').forEach(function (el) {
      if (el.getBoundingClientRect().top < window.innerHeight) return;
      el.classList.add('wait');
      watch.observe(el);
    });
  }

  // A trailing arrow gets its own element, so it can move and isn't read aloud.
  function setText(node, text) {
    var m = /^(.*\S)\s+([→↗↓])$/.exec(text || '');
    node.textContent = m ? m[1] + '\u00a0' : text;
    if (!m) return;
    var arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.setAttribute('data-to', m[2]);
    arrow.textContent = m[2];
    node.appendChild(arrow);
  }

  function isDark(theme) { return theme === 'dark' || (theme === 'system' && darkDevice.matches); }

  // Changes the whole page at once, with a sweep of grain across it.
  var lastSweep = null;
  function sweepPage(change, how) {
    if (!moving() || !document.startViewTransition) { change(); return; }
    root.classList.remove('words', 'back');
    how.concat('sweeping').forEach(function (name) { root.classList.add(name); });
    var sweep = lastSweep = document.startViewTransition(change);
    function done() { if (lastSweep === sweep) root.classList.remove('sweeping', 'words', 'back'); }
    sweep.ready.catch(function () {});  // a newer click replaced this one
    sweep.finished.then(done, done);
  }

  function setTheme(theme) {
    var same = isDark(theme) === isDark(state.theme);
    state.theme = theme;  // set now, so a second quick click compares with this one
    if (same) switchTheme(); else sweepPage(switchTheme, []);
  }

  function switchTheme() {
    var theme = state.theme;
    applyTheme(theme);
    try {
      if (theme === 'system') localStorage.removeItem('omt-theme');
      else localStorage.setItem('omt-theme', theme);
    } catch (e) {}
    render();
  }

  function setLang(lang) {
    var same = lang === state.lang;
    state.lang = lang;
    if (same) switchLang(); else sweepPage(switchLang, lang === 'en' ? ['words', 'back'] : ['words']);
  }

  function switchLang() {
    var lang = state.lang;
    document.documentElement.lang = lang;
    try { localStorage.setItem('omt-lang', lang); } catch (e) {}
    render();
  }

  function formatRepoMeta(repo, t) {
    var parts = [];
    if (repo.language) parts.push(repo.language);
    if (repo.pushedAt) {
      var d = new Date(repo.pushedAt);
      parts.push(t.months[d.getMonth()] + ' ' + d.getFullYear());
    }
    return parts.join(' · ');
  }

  // A row is either a fetched GitHub repo ({name, url, description, ...}) or a
  // catalog entry ({id, name: {en,tr}, url?, meta: {en,tr}, desc: {en,tr}}).
  function buildRow(entry, t) {
    var isCatalog = !!entry.id;
    var row = document.createElement(entry.url ? 'a' : 'div');
    row.className = 'repo-row';
    if (entry.url) {
      row.href = entry.url;
      if (!isCatalog) {
        row.target = '_blank';
        row.rel = 'noopener';
      }
    }

    var line1 = document.createElement('div');
    line1.className = 'repo-line1';
    var name = document.createElement('span');
    name.className = 'repo-name';
    name.textContent = isCatalog ? entry.name[state.lang] : entry.name;
    var meta = document.createElement('span');
    meta.className = 'repo-meta';
    meta.textContent = isCatalog ? entry.meta[state.lang] : formatRepoMeta(entry, t);
    line1.appendChild(name);
    line1.appendChild(meta);

    var desc = document.createElement('p');
    desc.className = 'repo-desc';
    desc.textContent = isCatalog ? entry.desc[state.lang] : (entry.description || t.noDesc);
    if (isCatalog && entry.url) {
      var more = document.createElement('span');
      more.className = 'repo-more';
      setText(more, t.writeupLabel);
      desc.appendChild(more);
    }

    row.appendChild(line1);
    row.appendChild(desc);
    return row;
  }

  function buildList(entries, t) {
    var list = document.createElement('div');
    list.className = 'repo-list';
    entries.forEach(function (entry) { list.appendChild(buildRow(entry, t)); });
    var end = document.createElement('div');
    end.className = 'repo-list-end';
    list.appendChild(end);
    return list;
  }

  function renderFeatured(t) {
    var host = $('featured-list');
    if (!host) return;
    host.textContent = '';
    FEATURED.forEach(function (f) {
      var row = buildRow(f.entry, t);
      row.setAttribute('data-bar', f.bar);
      host.appendChild(row);
    });
  }

  // The catalog shows at once; new GitHub repos join the first list when they arrive.
  function renderProjectsPage(t) {
    var body = $('projects-body');
    if (!body) return;

    function group(title, entries) {
      var block = document.createElement('div');
      block.className = 'cat-block';
      var h = document.createElement('h2');
      h.className = 'section-h cat-h';
      h.textContent = title;
      block.appendChild(h);
      block.appendChild(buildList(entries, t));
      return block;
    }

    var own = LOCAL_PROJECTS.filter(function (p) { return p.group !== 'uni'; });
    var uni = LOCAL_PROJECTS.filter(function (p) { return p.group === 'uni'; });
    body.textContent = '';
    body.appendChild(group(t.groupPersonal, own.concat(state.repos)));
    body.appendChild(group(t.groupUni, uni));
  }

  // Everything that changes with the language.
  function fill() {
    var t = strings[state.lang] || strings.en;

    var titleKey = document.body.getAttribute('data-title') || TITLE_KEYS[page];
    document.title = t[titleKey] || t.titleHome;

    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      setText(nodes[i], t[nodes[i].getAttribute('data-i18n')]);
    }

    document.querySelectorAll('.site-nav a, .toggle-row button').forEach(function (el) {
      el.style.setProperty('--n', el.textContent.length);  // the length of its underline
    });

    var motionSwitch = $('motion-switch');
    if (motionSwitch) motionSwitch.textContent = moving() ? t.motionOff : t.motionOn;

    if (page === 'home') renderFeatured(t);
    if (page === 'projects') renderProjectsPage(t);
  }

  // The two languages rarely need the same room. Each text gets the larger of
  // the two, so nothing else on the page moves when the language changes.
  var TEXTS = '.stats *, .crumb-row, .repo-line1, main p, main h1, main h2, main h3, main li, main dt, main dd, main .button, .page > footer > *, .consent p, .consent button';
  function holdPlaces() {
    var lang = state.lang;
    function sizes(l) {
      state.lang = l;
      fill();
      var els = Array.prototype.slice.call(document.querySelectorAll(TEXTS));
      els.forEach(function (el) { el.style.minHeight = el.style.minWidth = ''; });
      return els.map(function (el) {
        var s = getComputedStyle(el), px = parseFloat;
        return {
          el: el,
          h: el.getBoundingClientRect().height - px(s.paddingTop) - px(s.paddingBottom) - px(s.borderTopWidth) - px(s.borderBottomWidth),
          w: el.getBoundingClientRect().width - px(s.paddingLeft) - px(s.paddingRight) - px(s.borderLeftWidth) - px(s.borderRightWidth),
          // its width moves others only when they stand side by side
          beside: s.display === 'inline-block' || /flex|grid/.test(getComputedStyle(el.parentNode).display)
        };
      });
    }
    var other = sizes(lang === 'en' ? 'tr' : 'en');
    sizes(lang).forEach(function (now, i) {
      var was = other[i];
      if (!was) return;
      if (was.h > now.h + 0.1) now.el.style.minHeight = was.h + 'px';
      if (now.beside && was.w > now.w + 0.1) now.el.style.minWidth = was.w + 'px';
    });
  }

  function render() {
    holdPlaces();

    var copyright = $('copyright');
    if (copyright) copyright.textContent = '© ' + new Date().getFullYear() + ' Mehmet Ömer Tepe';

    var navLinks = document.querySelectorAll('.site-nav a');
    for (var j = 0; j < navLinks.length; j++) {
      var isCurrent = navLinks[j].getAttribute('data-nav') === page;
      navLinks[j].classList.toggle('active', isCurrent);
      if (isCurrent) navLinks[j].setAttribute('aria-current', 'page');
      else navLinks[j].removeAttribute('aria-current');
    }

    $('lang-en').classList.toggle('active', state.lang === 'en');
    $('lang-tr').classList.toggle('active', state.lang === 'tr');
    $('theme-system').classList.toggle('active', state.theme === 'system');
    $('theme-light').classList.toggle('active', state.theme === 'light');
    $('theme-dark').classList.toggle('active', state.theme === 'dark');

    // let page-local scripts (e.g. the case-study demo) react to lang/theme changes
    try { document.dispatchEvent(new CustomEvent('omt:render')); } catch (e) {}
  }

  function fetchRepos() {
    try {
      var cached = JSON.parse(sessionStorage.getItem(REPO_CACHE_KEY));
      if (cached && Date.now() - cached.t < REPO_CACHE_TTL) {
        state.repos = cached.repos;
        render();
        return;
      }
    } catch (e) {}

    fetch('https://api.github.com/users/' + GITHUB_USERNAME + '/repos?per_page=100&sort=pushed')
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        state.repos = data
          .filter(function (r) {
            var name = r.name.toLowerCase();
            return !r.fork && !name.endsWith('.github.io') && HIDDEN_REPOS.indexOf(name) === -1;
          })
          .map(function (r) {
            return {
              name: r.name,
              url: r.html_url,
              description: r.description,
              language: r.language,
              pushedAt: r.pushed_at
            };
          });
        try { sessionStorage.setItem(REPO_CACHE_KEY, JSON.stringify({ t: Date.now(), repos: state.repos })); } catch (e) {}
        render();
      })
      .catch(function () {}); // no GitHub: the catalog is already on the page
  }

  // ---- privacy: consent banner, opt-in analytics, email assembly ----
  // Analytics = GoatCounter: anonymous, cookieless visit counts. It only
  // loads after the visitor allows it; the choice is kept in localStorage
  // and can be changed any time via the "privacy" link in the footer.

  function getConsent() {
    try {
      var raw = localStorage.getItem(CONSENT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function saveConsent(analytics) {
    try { localStorage.setItem(CONSENT_KEY, JSON.stringify({ analytics: !!analytics, t: Date.now() })); } catch (e) {}
  }

  function loadAnalytics() {
    if (document.querySelector('script[data-goatcounter]')) return;
    var s = document.createElement('script');
    s.async = true;
    s.src = ANALYTICS_SRC;
    s.setAttribute('data-goatcounter', ANALYTICS_ENDPOINT);
    document.head.appendChild(s);
  }

  function padForConsent() {
    var el = $('consent');
    document.body.style.paddingBottom = el ? el.offsetHeight + 'px' : '';
  }

  function hideConsent() {
    var el = $('consent');
    if (el) el.parentNode.removeChild(el);
    padForConsent();
  }

  function applyConsent(analytics) {
    saveConsent(analytics);
    if (analytics) loadAnalytics();
    hideConsent();
  }

  function showConsent(current) {
    hideConsent();
    var wrap = document.createElement('div');
    wrap.className = 'consent';
    wrap.id = 'consent';
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Privacy choices');

    var inner = document.createElement('div');
    inner.className = 'consent-inner';

    var text = document.createElement('p');
    text.className = 'consent-text';
    text.setAttribute('data-i18n', 'consentText');
    inner.appendChild(text);

    var actions = document.createElement('div');
    actions.className = 'consent-actions';
    // the filled button is the saved choice; before there is one, neither is filled
    function action(key, value) {
      var b = document.createElement('button');
      b.setAttribute('data-i18n', key);
      b.setAttribute('aria-pressed', String(!!current && !!current.analytics === value));
      b.addEventListener('click', function () { applyConsent(value); });
      actions.appendChild(b);
    }
    action('consentYes', true);
    action('consentNo', false);
    inner.appendChild(actions);

    wrap.appendChild(inner);
    document.body.appendChild(wrap);
    render();
    padForConsent();
  }

  function initMotion() {
    var footer = document.querySelector('footer');
    var button = document.createElement('button');
    button.className = 'privacy-link';
    button.id = 'motion-switch';
    button.addEventListener('click', function () {
      var on = !moving();
      try { localStorage.setItem('omt-motion', on ? 'on' : 'off'); } catch (e) {}
      setMotion(on);
    });
    footer.insertBefore(button, footer.lastElementChild);
    lessMotion.addEventListener('change', function () {
      var choice = null;
      try { choice = localStorage.getItem('omt-motion'); } catch (e) {}
      if (!choice) setMotion(!lessMotion.matches);
    });
  }

  function initPrivacy() {
    // assemble the contact email at runtime so plain-HTML harvesters miss it
    var email = $('email-link');
    if (email) {
      var addr = email.getAttribute('data-u') + '@' + email.getAttribute('data-d');
      email.href = 'mailto:' + addr;
      email.textContent = addr;
    }

    var footer = document.querySelector('footer');
    if (footer) {
      var link = document.createElement('button');
      link.className = 'privacy-link';
      link.setAttribute('data-i18n', 'privacyLink');
      link.addEventListener('click', function () { showConsent(getConsent()); });
      footer.insertBefore(link, footer.lastElementChild);
    }

    var consent = getConsent();
    if (consent === null) showConsent(null);
    else if (consent.analytics) loadAnalytics();
  }

  window.addEventListener('resize', padForConsent);

  // Init
  var savedTheme = null;
  try { savedTheme = localStorage.getItem('omt-theme'); } catch (e) {}
  if (savedTheme === 'light' || savedTheme === 'dark') state.theme = savedTheme;
  applyTheme(state.theme);

  var savedLang = null;
  try { savedLang = localStorage.getItem('omt-lang'); } catch (e) {}
  if (savedLang !== 'en' && savedLang !== 'tr') {
    savedLang = (navigator.language || '').toLowerCase().indexOf('tr') === 0 ? 'tr' : 'en';
  }
  state.lang = savedLang;
  document.documentElement.lang = savedLang;

  $('lang-en').addEventListener('click', function () { setLang('en'); });
  $('lang-tr').addEventListener('click', function () { setLang('tr'); });
  $('theme-system').addEventListener('click', function () { setTheme('system'); });
  $('theme-light').addEventListener('click', function () { setTheme('light'); });
  $('theme-dark').addEventListener('click', function () { setTheme('dark'); });

  initMotion(); // both before render(), which fills in their text
  initPrivacy();
  render();
  initReveal();

  // the room each text needs depends on the width of the page and on its font
  var width = window.innerWidth;
  window.addEventListener('resize', function () {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    render();
  });
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(render);
  if (page === 'projects') fetchRepos();
})();
