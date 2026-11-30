/* Helper bahasa untuk halaman statis XStarZG (/funding/, /risk/).
   Memakai kunci localStorage yang SAMA dengan terminal (xstarzg_lang), sehingga
   pilihan bahasa pengguna konsisten di seluruh situs. Mendukung dua bahasa yang
   juga dipakai pemilih bahasa terminal: Indonesia (id) dan English (en). */
(function () {
  'use strict';
  var KEY = 'xstarzg_lang';
  var SUPPORTED = ['id', 'en'];
  var DEFAULT = 'id';

  function resolve(tag) {
    var raw = String(tag || '').trim().toLowerCase();
    if (!raw) return '';
    for (var i = 0; i < SUPPORTED.length; i++) {
      if (raw === SUPPORTED[i] || raw.indexOf(SUPPORTED[i] + '-') === 0) return SUPPORTED[i];
    }
    if (raw.indexOf('in') === 0) return 'id';
    return '';
  }

  function stored() {
    try { return resolve(localStorage.getItem(KEY)) || ''; } catch (e) { return ''; }
  }

  var lang = stored() || resolve(navigator.language) || DEFAULT;
  var dictionaries = { id: {}, en: {} };
  var listeners = [];

  function t(key) {
    var dict = dictionaries[lang] || {};
    if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
    var fallback = dictionaries[DEFAULT] || {};
    return Object.prototype.hasOwnProperty.call(fallback, key) ? fallback[key] : key;
  }

  function apply() {
    document.documentElement.setAttribute('lang', lang);
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-i18n');
      var text = t(key);
      if (text !== key) nodes[i].textContent = text;
    }
    var titles = document.querySelectorAll('[data-i18n-title]');
    for (var j = 0; j < titles.length; j++) {
      var tk = titles[j].getAttribute('data-i18n-title');
      var tt = t(tk);
      if (tt !== tk) titles[j].setAttribute('title', tt);
    }
    var selects = document.querySelectorAll('[data-lang-select]');
    for (var k = 0; k < selects.length; k++) selects[k].value = lang;
  }

  function set(next) {
    var value = resolve(next) || DEFAULT;
    if (value === lang) return;
    lang = value;
    try { localStorage.setItem(KEY, lang); } catch (e) { /* mode privat */ }
    apply();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](lang); } catch (e) { /* jangan hentikan halaman */ }
    }
  }

  function load(map) {
    dictionaries = {
      id: (map && map.id) || {},
      en: (map && map.en) || {}
    };
    apply();
  }

  function onChange(cb) { if (typeof cb === 'function') listeners.push(cb); }

  var selects = document.querySelectorAll('[data-lang-select]');
  for (var i = 0; i < selects.length; i++) {
    selects[i].value = lang;
    selects[i].addEventListener('change', function (e) { set(e.target.value); });
  }
  document.documentElement.setAttribute('lang', lang);

  window.XSZI18N = {
    get lang() { return lang; },
    isEnglish: function () { return lang === 'en'; },
    t: t,
    load: load,
    apply: apply,
    set: set,
    onChange: onChange
  };
})();
