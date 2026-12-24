import {
  RESTAURANT_CATEGORY_KEYS,
  buildRestaurantMarkerDataUrl,
  buildVworldTileUrl,
  type RestaurantCategoryKey,
} from '@repo/utils';

export interface MapInitialCenter {
  lat: number;
  lng: number;
}

// 빌드 시점에 카테고리별 마커 SVG data URL 18개(8 카테고리 + generic, 각 선택/비선택)
// 를 한 번 만들어 HTML 의 JS 변수로 inject. 런타임에는 lookup 한 번이면 끝.
const buildIconCache = (): Record<string, { off: string; on: string }> => {
  const cache: Record<string, { off: string; on: string }> = {
    _: {
      off: buildRestaurantMarkerDataUrl(null, false),
      on: buildRestaurantMarkerDataUrl(null, true),
    },
  };
  for (const k of RESTAURANT_CATEGORY_KEYS) {
    cache[k] = {
      off: buildRestaurantMarkerDataUrl(k as RestaurantCategoryKey, false),
      on: buildRestaurantMarkerDataUrl(k as RestaurantCategoryKey, true),
    };
  }
  return cache;
};

// 지도 WebView/iframe 에 주입할 HTML. native 는 react-native-webview, web 은
// <iframe srcDoc> 으로 같은 HTML 을 띄운다. post 함수는 두 컨텍스트 모두 지원:
//   - native WebView: window.ReactNativeWebView.postMessage(string)
//   - iframe in web : window.parent.postMessage(string, '*')
// 부모 → 인스턴스 데이터 푸시:
//   - native: WebView.injectJavaScript("window.__setMarkers(...) / __setSelected(...) / __flyTo(...) / __fitTo(...)")
//   - web   : iframe.contentWindow.postMessage({ type:'setData', ... })
//     → HTML 안에서 message 리스너가 받아 라우팅.
// 채널을 marker / selected 로 나눈 이유: 기존 __setData 가 selection 한 번
// 바꿀 때마다 vectorSource.clear() + N 개 feature 재생성이 일어나 비쌌다.
// 분리하면 selection 변경은 prev/next 두 setStyle 만으로 끝난다.
//
// initialCenter: 부모가 권한 결정 후 확정한 시작 좌표 (granted → 사용자 위치,
// denied → 서울시청). 마커가 들어와도 자동 fit 하지 않으므로 첫 화면이 흔들리지
// 않는다. "내 위치" 같은 이동은 __flyTo 메시지로 명시 호출.
export const buildPublicRestaurantsMapHtml = (
  apiKey: string,
  initialCenter: MapInitialCenter = { lat: 37.5665, lng: 126.978 },
  // 앱 테마 → 지도 베이스맵. 라이트=일반(Base), 다크=야간(midnight). VWorld 가
  // 제공하는 실제 다크 타일이라 CSS invert 같은 트릭이 필요 없다(웹 MapCanvas
  // 와 동일 전략). 런타임 전환은 __setMode 로 — WebView 재마운트 없이.
  mode: 'light' | 'dark' = 'light',
): string => {
  const dark = mode === 'dark';
  const baseTileUrl = buildVworldTileUrl(apiKey, 'Base');
  const darkTileUrl = buildVworldTileUrl(apiKey, 'midnight');
  const iconCache = buildIconCache();
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/ol@10.3.1/ol.css" />
<style>
  html, body, #map { margin: 0; padding: 0; height: 100%; width: 100%; }
  body { background: ${dark ? '#09090b' : '#f4f4f5'}; -webkit-tap-highlight-color: transparent; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://cdn.jsdelivr.net/npm/ol@10.3.1/dist/ol.js"></script>
<script>
(function() {
  var post = function(msg) {
    var s = JSON.stringify(msg);
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(s);
    } else if (window.parent && window.parent !== window) {
      window.parent.postMessage(s, '*');
    }
  };

  var BASE_TILE_URL = ${JSON.stringify(baseTileUrl)};
  var DARK_TILE_URL = ${JSON.stringify(darkTileUrl)};
  // 어두운 베이스맵(야간)에서는 마커 라벨을 흰 글자 + 어두운 외곽선으로 반전한다.
  // __setMode 가 런타임에 이 값을 바꾸면 이후 makeMarkerStyle 호출이 따라간다.
  var darkBg = ${dark};

  var tileSource = new ol.source.XYZ({
    url: darkBg ? DARK_TILE_URL : BASE_TILE_URL,
    crossOrigin: 'anonymous',
  });
  var errored = false;
  tileSource.on('tileloaderror', function() {
    if (errored) return;
    errored = true;
    post({ type: 'tileError' });
  });

  var baseLayer = new ol.layer.Tile({ source: tileSource });
  var vectorSource = new ol.source.Vector();
  // declutter:true — 모든 마커의 라벨이 노출되더라도 겹치는 텍스트는 OL 이
  // 자동으로 숨김. 도심 밀집 지역에서 글자 충돌을 막아준다.
  var vectorLayer = new ol.layer.Vector({ source: vectorSource, declutter: true });

  var map = new ol.Map({
    target: 'map',
    layers: [baseLayer, vectorLayer],
    view: new ol.View({
      center: ol.proj.fromLonLat([${initialCenter.lng}, ${initialCenter.lat}]),
      zoom: 15,
    }),
    controls: [],
  });

  var userInteracted = false;
  map.on('pointerdrag', function() { userInteracted = true; });
  map.getViewport().addEventListener('wheel', function() { userInteracted = true; });

  function computeBbox() {
    var v = map.getView();
    var size = map.getSize();
    if (!size) return null;
    var ext = v.calculateExtent(size);
    var a = ol.proj.toLonLat([ext[0], ext[1]]);
    var b = ol.proj.toLonLat([ext[2], ext[3]]);
    return { minLng: a[0], minLat: a[1], maxLng: b[0], maxLat: b[1] };
  }

  map.on('moveend', function() {
    if (!userInteracted) return;
    var bbox = computeBbox();
    if (bbox) post({ type: 'viewport', bbox: bbox });
  });

  map.on('click', function(evt) {
    var feat = map.forEachFeatureAtPixel(evt.pixel, function(f) { return f; }, { hitTolerance: 4 });
    if (feat) {
      var id = feat.get('markerId');
      if (id) post({ type: 'marker', id: id });
    }
  });

  // 카테고리별 마커 data URL 캐시. 빌드 시점에 미리 18개를 만들어 inject.
  var ICONS = ${JSON.stringify(iconCache)};

  // 비선택: 원형 26×26 + 카테고리 라인 아이콘. 선택: 핀 32×48 + 같은 아이콘.
  // 카테고리 매칭 실패 또는 null 이면 '_' (generic 식기) 사용.
  function makeMarkerStyle(catKey, label, selected) {
    var entry = ICONS[catKey] || ICONS['_'];
    var src = selected ? entry.on : entry.off;
    var styleObj = {
      image: new ol.style.Icon({
        anchor: selected ? [0.5, 1] : [0.5, 0.5],  // 선택 핀은 꼭지점, 비선택 원은 중심
        src: src,
      }),
    };
    if (label) {
      styleObj.text = new ol.style.Text({
        text: label,
        offsetY: selected ? -54 : 20,  // 핀 위 vs 원 아래
        font: (selected ? 'bold 12px' : '11px') + ' sans-serif',
        fill: new ol.style.Fill({ color: darkBg ? '#f8fafc' : '#0f172a' }),
        stroke: new ol.style.Stroke({ color: darkBg ? '#0f172a' : '#fff', width: 3 }),
      });
    }
    return new ol.style.Style(styleObj);
  }

  var currentSelectedId = null;

  window.__setMarkers = function(payload) {
    var markers = (typeof payload === 'string') ? JSON.parse(payload) : payload;
    if (!markers) markers = [];
    vectorSource.clear();
    for (var i = 0; i < markers.length; i++) {
      var m = markers[i];
      var feat = new ol.Feature({
        geometry: new ol.geom.Point(ol.proj.fromLonLat([m.lng, m.lat])),
      });
      feat.setId(m.id);            // getFeatureById 로 selection 갱신 시 O(1) lookup
      feat.set('markerId', m.id);
      feat.set('label', m.name);   // selection 복원 시 라벨 재사용
      feat.set('catKey', m.categoryKey || '_');
      feat.setStyle(makeMarkerStyle(feat.get('catKey'), m.name, false));
      vectorSource.addFeature(feat);
    }
    // markers 가 바뀌어도 현재 selection 은 유지 — 새 set 에 동일 id 가 있으면 다시 강조.
    if (currentSelectedId !== null) {
      var sel = vectorSource.getFeatureById(currentSelectedId);
      if (sel) sel.setStyle(makeMarkerStyle(sel.get('catKey'), sel.get('label'), true));
    }
    // 자동 fit 없음 — 첫 진입의 중심은 부모가 initialCenter 로 결정. 마커가
    // 늦게 들어와서 화면이 갑자기 옮겨가는 일을 막는다.
  };

  window.__setSelected = function(payload) {
    var id = (typeof payload === 'string') ? JSON.parse(payload) : payload;
    var nextId = (id === undefined || id === null || id === '') ? null : id;
    if (nextId === currentSelectedId) return;
    if (currentSelectedId !== null) {
      var prev = vectorSource.getFeatureById(currentSelectedId);
      if (prev) prev.setStyle(makeMarkerStyle(prev.get('catKey'), prev.get('label'), false));
    }
    currentSelectedId = nextId;
    if (nextId !== null) {
      var next = vectorSource.getFeatureById(nextId);
      if (next) next.setStyle(makeMarkerStyle(next.get('catKey'), next.get('label'), true));
    }
  };

  // "내 위치" 버튼 등에서 호출 — 부드럽게 중심 이동. 사용자가 패닝하지 않은
  // 상태로 도착하므로 userInteracted 플래그는 건드리지 않음.
  window.__flyTo = function(payload) {
    var p = (typeof payload === 'string') ? JSON.parse(payload) : payload;
    if (!p || typeof p.lat !== 'number' || typeof p.lng !== 'number') return;
    var view = map.getView();
    view.animate({
      center: ol.proj.fromLonLat([p.lng, p.lat]),
      zoom: typeof p.zoom === 'number' ? p.zoom : view.getZoom(),
      duration: 400,
    });
  };

  // 검색 결과가 다 보이게 맞춘다. topInset/bottomInset 은 검색 카드와 목록 시트가 가리는 높이(px).
  // 둘러보던 지역으로 돌아갈 때(isRegion)는 지도 전체가 그 지역이라 여백 없이 맞춘다.
  // 사용자가 옮긴 것이 아니므로 userInteracted 를 내려 "이 지역에서 재검색" 이 뜨지 않게 한다.
  window.__fitTo = function(payload) {
    var p = (typeof payload === 'string') ? JSON.parse(payload) : payload;
    var size = map.getSize();
    if (!p || !p.coords || p.coords.length === 0 || !size) return;
    var pts = p.coords.map(function(c) { return ol.proj.fromLonLat([c.lng, c.lat]); });
    var pad = 48;
    var top = (p.topInset || 0) + pad;
    // 키보드 등으로 화면이 낮아져도 맞출 자리(80px)는 남긴다.
    var bottom = Math.max(0, Math.min((p.bottomInset || 0) + pad, size[1] - top - 80));
    userInteracted = false;
    map.getView().fit(ol.extent.boundingExtent(pts), {
      padding: p.isRegion ? [0, 0, 0, 0] : [top, pad, bottom, pad],
      duration: 400,
      maxZoom: 17,
    });
  };

  // 기존 호출자(예: iframe-in-web 의 postMessage type:setData) 호환 유지.
  window.__setData = function(payload) {
    var data = (typeof payload === 'string') ? JSON.parse(payload) : payload;
    window.__setMarkers(data.markers || []);
    window.__setSelected(data.selectedId !== undefined ? data.selectedId : null);
  };

  // 앱 테마 변경 시 호출 — map 재생성 없이 타일 레이어(일반↔야간)와 라벨 색만
  // 교체한다(줌/센터/선택 유지). mode 는 'light' | 'dark' 단순 문자열이라 JSON
  // 파싱하지 않는다. 같은 모드면 no-op — 중복 setUrl 로 인한 타일 깜빡임 방지.
  window.__setMode = function(mode) {
    var nextDark = (mode === 'dark');
    if (nextDark === darkBg) return;
    darkBg = nextDark;
    tileSource.setUrl(darkBg ? DARK_TILE_URL : BASE_TILE_URL);
    document.body.style.background = darkBg ? '#09090b' : '#f4f4f5';
    // 모든 마커 라벨 색을 새 배경에 맞게 다시 칠한다 (선택 상태 보존).
    var feats = vectorSource.getFeatures();
    for (var i = 0; i < feats.length; i++) {
      var f = feats[i];
      f.setStyle(makeMarkerStyle(f.get('catKey'), f.get('label'), f.getId() === currentSelectedId));
    }
  };

  // iframe in web: 부모로부터 메시지 받아 처리. native WebView 는
  // injectJavaScript 로 직접 호출되므로 이 리스너가 트리거되지 않는다.
  window.addEventListener('message', function(e) {
    var msg;
    try { msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; }
    catch (err) { return; }
    if (!msg) return;
    if (msg.type === 'setData') window.__setData(msg);
    else if (msg.type === 'setMarkers') window.__setMarkers(msg.markers || []);
    else if (msg.type === 'setSelected') window.__setSelected(msg.id);
    else if (msg.type === 'setMode') window.__setMode(msg.mode);
    else if (msg.type === 'flyTo') window.__flyTo(msg);
    else if (msg.type === 'fitTo') window.__fitTo(msg);
  });

  post({ type: 'ready' });
})();
</script>
</body>
</html>`;
};
