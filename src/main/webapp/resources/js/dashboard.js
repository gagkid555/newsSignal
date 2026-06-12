/* 대시보드 클라이언트
 * - 수집 버튼: CSRF 토큰을 헤더에 담아 POST /collect/run
 * - 데이터: GET /api/dashboard
 * - XSS 방지: textContent/esc() 사용 */
(function () {
  var ctx = document.body.getAttribute('data-ctx') || '';
  var csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var LABEL = { GOOD: '호재', BAD: '악재', NEUTRAL: '중립', MIXED: '혼합' };
  var allIssuesData  = [];
  var allSectorsData = [];
  var lastMacroSignals = [];
  var currentSectorStocks = [];
  var CHUNK_SIZE = 15; // 한 번에 KIS API를 호출할 종목 수

  /* ───────────── 데이터 로드 ───────────── */
  function load() {
    Promise.all([
      fetch(ctx + '/api/dashboard').then(function (r) { return r.json(); }),
      fetch(ctx + '/api/macro/prices').then(function (r) { return r.json(); }).catch(function() { return {}; })
    ])
    .then(function (results) {
      var dashData = results[0];
      var macroData = results[1] && results[1].prices ? results[1].prices : {};
      render(dashData, macroData);
    })
    .catch(function () {
      document.getElementById('issues').innerHTML =
        '<div class="empty">데이터를 불러오지 못했습니다. 다시 새로고침 시도하세요.</div>';
    });
  }

  function render(data, macroData) {
    allIssuesData  = (data.topIssues || []).concat(data.moreIssues || []);
    allSectorsData = data.sectors || [];
    lastMacroSignals = data.macroSignals || [];
    renderFilteredIssues();
    renderMacro(lastMacroSignals, macroData || {});
    renderSectors(allSectorsData);
  }

  /* ───────────── 이슈 카드 ───────────── */
  function issueRow(it) {
    var sectors = (it.sectors || '').split(',').filter(Boolean)
      .map(function (s) { return '<span class="chip">' + esc(s.trim()) + '</span>'; }).join('');
    var sign = it.score > 0 ? '+' : '';
    var summaryText = it.summary || it.title;
    return '<div class="item" data-group-id="' + it.id + '" style="cursor:pointer;">'
      + '<span class="sig ' + esc((it.type || '').toLowerCase()) + '">' + (LABEL[it.type] || '-') + '</span>'
      + '<h3 class="item-title">' + esc(it.title) + '</h3>'
      + '<p class="item-summary">' + esc(summaryText) + '</p>'
      + '<div class="meta">영향도 ' + sign + esc(it.score) + ' · 유사 ' + esc(it.dup) + '건</div>'
      + '<div class="chips">' + sectors + '</div></div>';
  }

  /* ───────────── 거시경제 ───────────── */
  function renderMacro(list, macroData) {
    var el = document.getElementById('macroSignals');
    var required = ['코스피', '코스닥', '환율', '유가', '금', '은'];
    var macroKeys = {'코스피':'KOSPI', '코스닥':'KOSDAQ', '환율':'환율', '유가':'유가', '금':'금', '은':'은'};
    var map = {};
    (list || []).forEach(function (r) { map[r.name] = r; });
    var html = '';
    required.forEach(function (req) {
      var r = map[req];
      var mKey = macroKeys[req];
      var mData = (macroData && macroData[mKey]) || {};
      
      var priceStr = mData.price && mData.price !== '-' ? mData.price : '-';
      var signCode = mData.sign || '3';
      var priceColor = 'var(--neu)';
      var arrow = '';
      // 종목처럼 상승은 빨간색(var(--bad)가 index.css에선 붉은색), 하락은 파란/초록색(var(--good))
      if (signCode === '2' || signCode === '1') { priceColor = 'var(--bad)'; arrow = '▲'; }
      else if (signCode === '5' || signCode === '4') { priceColor = 'var(--good)'; arrow = '▼'; }
      
      var diffStr = mData.ratio && mData.ratio !== '0.00' ? (arrow + ' ' + mData.diff + ' (' + mData.ratio + '%)') : '';

      html += '<div class="m-item">';
      html += '  <div class="m-name">' + esc(req) + '</div>';
      html += '  <div class="m-price" style="font-size:18px; font-weight:700; margin:4px 0; color:' + priceColor + '">' + esc(priceStr) + ' <span style="font-size:12px; font-weight:normal;">' + esc(diffStr) + '</span></div>';
      html += '</div>';
    });
    el.innerHTML = html;
  }

  /* ───────────── 섹터 카드 ───────────── */
  function renderSectors(list) {
    var el = document.getElementById('sectorSignals');
    if (!list || !list.length) {
      el.innerHTML = '<div class="empty">섹터 분석 정보가 없습니다.</div>';
      return;
    }
    el.innerHTML = list.map(function (r, i) {
      var tot = r.total || 1;
      var avgColor = r.avg > 0 ? 'var(--good)' : r.avg < 0 ? 'var(--bad)' : 'var(--neu)';
      var sign = r.avg > 0 ? '+' : '';
      var stockCount = (r.stocks || []).length;
      var stockBadge = stockCount > 0
        ? '<span style="margin-left:8px; background:#3d4e6e; color:#a0b4d0; font-size:11px; padding:2px 8px; border-radius:10px; font-weight:600;">' + stockCount + '개 종목</span>'
        : '';
      return '<div class="srow" data-index="' + i + '">'
        + '<div class="line1">'
        + '  <span class="sname">' + esc(r.name) + '</span>'
        + '  <span class="stype">' + esc(r.type) + '</span>'
        + stockBadge
        + '  <span class="savg" style="color:' + avgColor + '">평균 ' + sign + esc(r.avg.toFixed(1)) + '</span>'
        + '</div>'
        + '<div class="gbbar">'
        + '  <div class="g" style="width:' + (r.good / tot * 100) + '%"></div>'
        + '  <div class="n" style="width:' + (r.neu  / tot * 100) + '%"></div>'
        + '  <div class="b" style="width:' + (r.bad  / tot * 100) + '%"></div>'
        + '</div>'
        + '<div class="gbcount">'
        + '  <span><span class="d" style="background:var(--good)"></span>호재 ' + r.good + '</span>'
        + '  <span><span class="d" style="background:var(--neu)"></span>중립 ' + r.neu  + '</span>'
        + '  <span><span class="d" style="background:var(--bad)"></span>악재 ' + r.bad  + '</span>'
        + '</div>'
        + '</div>';
    }).join('');
  }

  /* ───────────── 모달(뉴스 기사) ───────────── */
  var modal         = document.getElementById('articlesModal');
  var modalCloseBtn = document.getElementById('modalCloseBtn');
  var modalTitle    = document.getElementById('modalTitle');
  var modalBody     = document.getElementById('modalBody');

  function openArticlesModal(groupId, groupTitle) {
    modalTitle.textContent = groupTitle;
    modalBody.innerHTML = '<div class="loading-spinner">뉴스 불러오는 중...</div>';
    modal.style.display = 'flex';

    fetch(ctx + '/api/group/articles?groupId=' + groupId)
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (list) {
        if (!list || !list.length) {
          modalBody.innerHTML = '<div class="empty">상세 뉴스가 없습니다.</div>';
          return;
        }
        modalBody.innerHTML = list.map(function (n) {
          var repBadge = n.duplicate_yn === 'N' ? '<span class="rep-badge">대표</span>' : '';
          var link = n.naver_link || n.original_link || '#';
          return '<div class="modal-item" data-id="' + n.id + '" data-link="' + esc(link) + '">'
               + '  <h4>' + esc(n.title) + '</h4>'
               + '  <div class="mfoot">' + repBadge
               + '    <span class="press">' + esc(n.press) + '</span>'
               + '    <span class="pubdate">' + esc(n.pub_date || '') + '</span>'
               + '  </div></div>';
        }).join('');

        modalBody.querySelectorAll('.modal-item').forEach(function (item) {
          item.addEventListener('click', function () {
            var url = this.getAttribute('data-link');
            var id  = this.getAttribute('data-id');
            if (url && url !== '#') {
              window.open(url.indexOf('mock.link') !== -1 ? ctx + '/user/mock_article.jsp?id=' + id : url, '_blank');
            }
          });
        });
      })
      .catch(function () {
        modalBody.innerHTML = '<div class="empty">뉴스를 불러오지 못했습니다.</div>';
      });
  }

  if (modalCloseBtn) modalCloseBtn.addEventListener('click', function () { modal.style.display = 'none'; });
  if (modal) modal.addEventListener('click', function (e) { if (e.target === modal) modal.style.display = 'none'; });

  document.getElementById('issues') && document.getElementById('issues').addEventListener('click', function (e) {
    var item = e.target.closest('.item');
    if (item) {
      var groupId = item.getAttribute('data-group-id');
      if (groupId) openArticlesModal(groupId, item.querySelector('h3').textContent);
    }
  });

  /* ───────────── 종목 주가/재무 데이터 로드 ───────────── */
  function parseDartAmount(str) {
    if (!str) return null;
    var n = Number(String(str).replace(/,/g, ''));
    return isNaN(n) ? null : n;
  }

  function fetchStockListData(rowEl) {
    var code = rowEl.getAttribute('data-code');
    fetch(ctx + '/api/stock/info?type=list&code=' + encodeURIComponent(code))
      .then(function (res) { return res.json(); })
      .then(function (data) {
        /* 현재가·거래량·시가총액 */
        if (data.price) {
          var p = data.price;
          var sign = p.prdy_vrss_sign || '3';
          var isUp   = (sign === '1' || sign === '2');
          var isDown = (sign === '4' || sign === '5');
          var color  = isUp ? '#ff4d4d' : isDown ? '#19c37d' : '#e0e6f0';
          var prdy   = Number(p.prdy_vrss) || 0;
          var vrss   = isUp ? '+' + prdy.toLocaleString() : isDown ? prdy.toLocaleString() : '0';
          rowEl.querySelector('.st-price').innerHTML =
            '<span style="color:' + color + '; font-weight:600;">' + Number(p.stck_prpr).toLocaleString() + '</span>';
          rowEl.querySelector('.st-change').innerHTML =
            '<span style="color:' + color + ';">' + vrss + '<br><span style="font-size:11px;">(' + p.prdy_ctrt + '%)</span></span>';
          rowEl.querySelector('.st-vol').innerHTML = Number(p.acml_vol).toLocaleString();
          rowEl.querySelector('.st-amt').innerHTML = Math.floor(Number(p.acml_tr_pbmn) / 100000000).toLocaleString() + '억';
          rowEl.querySelector('.st-cap').innerHTML = Number(p.hts_avls).toLocaleString() + '억';
        }
        /* 매출액·영업이익 (DART) */
        if (data.finance && data.finance.list) {
          var salesCurr = null, salesPrev = null, opCurr = null, opPrev = null;
          data.finance.list.forEach(function (item) {
            if (item.account_nm === '매출액' || item.account_nm === '영업수익') {
              salesCurr = parseDartAmount(item.thstrm_amount);
              salesPrev = parseDartAmount(item.frmtrm_amount);
            } else if (item.account_nm === '영업이익' || item.account_nm === '영업이익(손실)') {
              opCurr = parseDartAmount(item.thstrm_amount);
              opPrev = parseDartAmount(item.frmtrm_amount);
            }
          });
          rowEl.querySelector('.st-sales').innerHTML =
            salesCurr !== null ? Math.floor(salesCurr / 100000000).toLocaleString() + '억' : '-';
          if (opCurr !== null) {
            var opStr = Math.floor(opCurr / 100000000).toLocaleString() + '억';
            if (opPrev !== null && opPrev !== 0) {
              var gr = ((opCurr - opPrev) / Math.abs(opPrev) * 100).toFixed(1);
              opStr += '<br><span style="font-size:11px; color:' + (gr > 0 ? '#ff4d4d' : '#19c37d') + ';">'
                     + (gr > 0 ? '+' : '') + gr + '%</span>';
            }
            rowEl.querySelector('.st-op').innerHTML = opStr;
          }
        }
      })
      .catch(function () { /* silent — 개별 종목 실패는 무시 */ });
  }

  /* ───────────── 종목 테이블 HTML 빌드 ───────────── */
  function buildStockTableHTML(stocks) {
    if (!stocks || stocks.length === 0) {
      return '<div class="empty" style="padding:20px;">관련 종목 정보가 없습니다.</div>';
    }
    var thL = 'position:sticky; top:0; z-index:10; padding:10px 12px; text-align:left;  white-space:nowrap; font-size:12px; font-weight:700; color:#e0e6f0; background:#2a3550; border-bottom:2px solid #3d4e6e;';
    var th  = 'position:sticky; top:0; z-index:10; padding:10px 12px; text-align:right; white-space:nowrap; font-size:12px; font-weight:700; color:#e0e6f0; background:#2a3550; border-bottom:2px solid #3d4e6e;';
    var tdL = 'padding:10px 12px; text-align:left;  white-space:nowrap; color:#e0e6f0;';
    var td  = 'padding:10px 12px; text-align:right; white-space:nowrap; color:#e0e6f0;';

    var html = '<div class="stock-table-wrapper" style="overflow-x:auto; max-height:550px; overflow-y:auto;">'
             + '<table id="sectorStockTable" style="width:100%; border-collapse:collapse; font-size:14px;">'
             + '<colgroup>'
             + '<col style="min-width:130px;"><col style="min-width:90px;"><col style="min-width:110px;">'
             + '<col style="min-width:90px;"><col style="min-width:100px;"><col style="min-width:100px;">'
             + '<col style="min-width:90px;"><col style="min-width:100px;">'
             + '</colgroup>'
             + '<thead><tr>'
             + '<th style="' + thL + '">종목명</th>'
             + '<th style="' + th  + '">현재가</th>'
             + '<th style="' + th  + '">전일대비</th>'
             + '<th style="' + th  + '">거래량</th>'
             + '<th style="' + th  + '">거래대금</th>'
             + '<th style="' + th  + '">시가총액</th>'
             + '<th style="' + th  + '">매출액</th>'
             + '<th style="' + th  + '">영업이익</th>'
             + '</tr></thead><tbody>';

    html += stocks.map(function (s) {
      return '<tr class="stock-row" data-code="' + esc(s.code) + '" style="cursor:pointer; border-bottom:1px solid #2a3550;">'
           + '<td style="' + tdL + ' font-weight:600;">' + esc(s.name)
           + '<br><span style="font-size:11px; color:#7090b0;">' + esc(s.code) + '</span></td>'
           + '<td class="st-price"  style="' + td + '">-</td>'
           + '<td class="st-change" style="' + td + '">-</td>'
           + '<td class="st-vol"    style="' + td + '">-</td>'
           + '<td class="st-amt"    style="' + td + '">-</td>'
           + '<td class="st-cap"    style="' + td + '">-</td>'
           + '<td class="st-sales"  style="' + td + '">-</td>'
           + '<td class="st-op"     style="' + td + '">-</td>'
           + '</tr>'
           + '<tr class="stock-details-row" style="display:none;">'
           + '<td colspan="8" style="padding:0; border:none;">'
           + '<div class="stock-details" style="padding:16px; background:#1a2540; border-bottom:1px solid #3d4e6e;"></div>'
           + '</td></tr>';
    }).join('');

    html += '</tbody></table></div>';
    return html;
  }

  /* ───────────── 스크롤 기반 데이터 로딩 ───────────── */
  var fetchQueue = [];
  var isFetching = false;
  
  function processFetchQueue() {
    if (isFetching || fetchQueue.length === 0) return;
    isFetching = true;
    var rowEl = fetchQueue.shift();
    fetchStockListData(rowEl);
    setTimeout(function() {
      isFetching = false;
      processFetchQueue();
    }, 250); // 0.25초 간격 (초당 4회 API 제한 맞춤)
  }

  function observeAllRows(container) {
    var wrapper = container.querySelector('.stock-table-wrapper');
    if (!wrapper) return;
    var observer = new IntersectionObserver(function(entries, obs) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          var rowEl = entry.target;
          if (!rowEl.hasAttribute('data-loaded')) {
            rowEl.setAttribute('data-loaded', 'true');
            fetchQueue.push(rowEl);
            processFetchQueue();
          }
        }
      });
    }, { root: wrapper, rootMargin: '300px 0px', threshold: 0 });

    var rows = container.querySelectorAll('.stock-row:not([data-loaded])');
    rows.forEach(function(row) {
      observer.observe(row);
    });
  }

  /* ───────────── 섹터 클릭 → 종목 패널 ───────────── */
  var sectorEl = document.getElementById('sectorSignals');
  if (sectorEl) {
    sectorEl.addEventListener('click', function (e) {
      var srow = e.target.closest('.srow');
      if (!srow) return;
      var idx    = parseInt(srow.getAttribute('data-index'), 10);
      var sector = allSectorsData[idx];
      if (!sector) return;

      currentSectorStocks = sector.stocks || [];
      var total = currentSectorStocks.length;

      /* 섹터명 + 종목 수 */
      document.getElementById('selectedSectorName').textContent =
        sector.name + ' 관련 종목 (총 ' + total + '개)';

      var container = document.getElementById('stockListContainer');

      /* 검색 바 */
      var searchBarHTML = total > 5
        ? '<div style="padding:10px 0 10px; display:flex; gap:10px; align-items:center;">'
        + '  <input id="stockSearchInput" type="text" placeholder="종목명 / 종목코드 검색..."'
        + '    style="flex:1; padding:9px 14px; border-radius:8px; border:1px solid #3d4e6e;'
        + '           background:#1a2540; color:#e0e6f0; font-size:14px; outline:none;">'
        + '  <span style="color:#7090b0; font-size:13px; white-space:nowrap;">총 ' + total + '개</span>'
        + '</div>'
        : '';

      container.innerHTML = searchBarHTML + buildStockTableHTML(currentSectorStocks);

      /* 카드 표시 + 스크롤 */
      document.getElementById('stockListCard').style.display = 'block';
      document.getElementById('stockListCard').scrollIntoView({ behavior: 'smooth' });

      /* 스크롤 시 로딩 관찰 */
      if (total > 0) observeAllRows(container);

      /* 검색 입력 */
      var searchInput = document.getElementById('stockSearchInput');
      if (searchInput) {
        searchInput.addEventListener('input', function () {
          var q = this.value.trim().toLowerCase();
          var filtered = q
            ? currentSectorStocks.filter(function (s) {
                return s.name.toLowerCase().indexOf(q) >= 0 || s.code.indexOf(q) >= 0;
              })
            : currentSectorStocks;

          /* 기존 테이블만 교체 */
          var oldTable = container.querySelector('#sectorStockTable');
          if (oldTable) {
            var wrapper = oldTable.parentElement; // div.stock-table-wrapper
            wrapper.outerHTML = buildStockTableHTML(filtered);
          }
          if (filtered.length > 0) observeAllRows(container);
        });
      }
    });
  }

  /* ───────────── 탭 클릭 공통 이벤트 (모달 포함) ───────────── */
  document.body.addEventListener('click', function (e) {
    var tabBtn = e.target.closest('.tab-btn');
    if (tabBtn) {
      var targetId      = tabBtn.getAttribute('data-target');
      var parentDetails = tabBtn.closest('.modal-body, .stock-details');
      if (!parentDetails) return;
      parentDetails.querySelectorAll('.tab-btn').forEach(function (b) {
        b.style.fontWeight = 'normal'; b.style.background = '#2a3550'; b.style.color = '#a0b4d0';
      });
      tabBtn.style.fontWeight = 'bold'; tabBtn.style.background = '#3d4e6e'; tabBtn.style.color = '#e0e6f0';
      parentDetails.querySelectorAll('.tab-content').forEach(function (c) { c.style.display = 'none'; });
      parentDetails.querySelector('.' + targetId).style.display = 'block';
    }
  });

  /* ───────────── 종목 모달 닫기 ───────────── */
  var stockModal = document.getElementById('stockDetailModal');
  var stockModalCloseBtn = document.getElementById('stockModalCloseBtn');
  if (stockModalCloseBtn) stockModalCloseBtn.addEventListener('click', function () { stockModal.style.display = 'none'; });
  if (stockModal) stockModal.addEventListener('click', function (e) { if (e.target === stockModal) stockModal.style.display = 'none'; });

  /* ───────────── 종목 행 클릭 → 팝업 표시 ───────────── */
  var stockListContainer = document.getElementById('stockListContainer');
  if (stockListContainer) {
    stockListContainer.addEventListener('click', function (e) {
      var stockRow = e.target.closest('.stock-row');
      if (!stockRow) return;

      var code = stockRow.getAttribute('data-code');
      // 종목명 추출 (첫번째 td의 첫번째 텍스트 노드)
      var nameNode = stockRow.querySelector('td').firstChild;
      var stockName = nameNode ? nameNode.textContent.trim() : '종목 상세';

      document.getElementById('stockModalTitle').textContent = stockName + ' (' + code + ')';
      var detailsDiv = document.getElementById('stockModalBody');
      detailsDiv.innerHTML = '<div style="color:#7090b0; text-align:center; padding:20px;">상세 데이터 불러오는 중...</div>';
      stockModal.style.display = 'flex';

      fetch(ctx + '/api/stock/info?type=details&code=' + encodeURIComponent(code))
        .then(function (res) { return res.json(); })
        .then(function (data) {
          /* 탭 UI */
          var tabStyle     = 'padding:8px 18px; cursor:pointer; border-radius:6px 6px 0 0; font-size:13px; font-weight:700; border:none; margin-right:4px;';
          var activeStyle  = tabStyle + ' background:#3d4e6e; color:#e0e6f0;';
          var normalStyle  = tabStyle + ' background:#2a3550; color:#a0b4d0;';

          var html = '<div style="border-bottom:2px solid #3d4e6e; margin-bottom:16px;">'
                   + '<button class="tab-btn" data-target="tab-company" style="' + activeStyle + '">기업정보</button>'
                   + '<button class="tab-btn" data-target="tab-chart"   style="' + normalStyle + '">일봉차트</button>'
                   + '</div>';

          // 기업정보 탭 (프리미엄 UI)
          html += '<div class="tab-content tab-company" style="display:block;">';
          html += renderCompanyDetails(data);
          html += '</div>';

          // 차트 탭
          html += '<div class="tab-content tab-chart" style="display:none; background:#1e2a40; padding:10px; border-radius:6px;">';
          html += '<div style="margin-bottom:10px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px;">';
          html += '<div style="display:flex; gap:4px; font-size:12px;" id="chartTimeframeGrp">';
          html += '<button class="tf-btn" data-tf="1" style="padding:4px 8px; cursor:pointer; background:#3d4e6e; color:#fff; border:none; border-radius:4px;">1분</button>';
          html += '<button class="tf-btn" data-tf="5" style="padding:4px 8px; cursor:pointer; background:#2a3550; color:#a0b4d0; border:none; border-radius:4px;">5분</button>';
          html += '<button class="tf-btn" data-tf="10" style="padding:4px 8px; cursor:pointer; background:#2a3550; color:#a0b4d0; border:none; border-radius:4px;">10분</button>';
          html += '<button class="tf-btn active" data-tf="D" style="padding:4px 8px; cursor:pointer; background:#ff5470; color:#fff; border:none; border-radius:4px;">일</button>';
          html += '<button class="tf-btn" data-tf="W" style="padding:4px 8px; cursor:pointer; background:#2a3550; color:#a0b4d0; border:none; border-radius:4px;">주</button>';
          html += '<button class="tf-btn" data-tf="M" style="padding:4px 8px; cursor:pointer; background:#2a3550; color:#a0b4d0; border:none; border-radius:4px;">월</button>';
          html += '</div>';
          html += '<div style="display:flex; gap:8px; font-size:13px; color:#a0b4d0; align-items:center;">';
          html += '<label style="cursor:pointer;"><input type="radio" name="chartType" value="candle" checked> 캔들</label>';
          html += '<label style="cursor:pointer;"><input type="radio" name="chartType" value="line"> 선</label>';
          html += '</div>';
          html += '</div>';
          
          html += '<div style="margin-bottom:10px; display:flex; gap:12px; flex-wrap:wrap; font-size:13px; color:#a0b4d0; padding:4px 8px; background:rgba(0,0,0,0.2); border-radius:4px;">';
          html += '<label style="cursor:pointer;"><input type="checkbox" id="chkSma5" checked style="margin-right:4px;"> SMA 5</label>';
          html += '<label style="cursor:pointer;"><input type="checkbox" id="chkSma20" checked style="margin-right:4px;"> SMA 20</label>';
          html += '<label style="cursor:pointer;"><input type="checkbox" id="chkSma60" checked style="margin-right:4px;"> SMA 60</label>';
          html += '<label style="cursor:pointer;"><input type="checkbox" id="chkBB" style="margin-right:4px;"> Bollinger Bands</label>';
          html += '<label style="cursor:pointer;"><input type="checkbox" id="chkRsi" style="margin-right:4px;"> RSI</label>';
          html += '<span id="chartLoading" style="display:none; color:#ff5470; margin-left:auto;">데이터 로딩 중...</span>';
          html += '</div>';
          html += '<div id="stockChartContainer" style="width:100%; height:400px;"></div>';
          html += '</div>';

          detailsDiv.innerHTML = html;

          // 차트 렌더링 로직 함수화
          var lwChart = null, candleSeries = null, lineSeries = null, volumeSeries = null;
          var sma5Series, sma20Series, sma60Series, bbUpper, bbLower, bbBasis, rsiSeries;
          var currentChartType = "candle";
          var currentData = [];
          var isChartInited = false;

          function initChart() {
            var containerEl = document.getElementById('stockChartContainer');
            if (typeof LightweightCharts === 'undefined') {
              containerEl.innerHTML = '<div style="color:#ff5470;">LightweightCharts 라이브러리를 로드하지 못했습니다.</div>';
              return;
            }
            lwChart = LightweightCharts.createChart(containerEl, {
              layout: { background: { type: 'solid', color: 'transparent' }, textColor: '#a0b4d0' },
              grid: { vertLines: { color: 'rgba(255, 255, 255, 0.05)' }, horzLines: { color: 'rgba(255, 255, 255, 0.05)' } },
              crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
              rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)', scaleMargins: { top: 0.1, bottom: 0.3 } },
              timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', timeVisible: true }
            });

            candleSeries = lwChart.addCandlestickSeries({ upColor: '#ff5470', downColor: '#4d9eff', borderVisible: false, wickUpColor: '#ff5470', wickDownColor: '#4d9eff' });
            lineSeries = lwChart.addLineSeries({ color: '#ff5470', lineWidth: 2, crosshairMarkerVisible: true });
            volumeSeries = lwChart.addHistogramSeries({ color: '#26a69a', priceFormat: { type: 'volume' }, priceScaleId: 'volume' });
            lwChart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });
            
            lineSeries.applyOptions({ visible: false }); // 기본은 캔들

            // 탭이 숨겨진 상태에서 생성시 크기 복구
            var ro = new ResizeObserver(function(entries) {
              var cr = entries[0].contentRect;
              if (cr.width > 0 && cr.height > 0) {
                lwChart.applyOptions({ width: cr.width, height: cr.height });
                lwChart.timeScale().fitContent();
              }
            });
            ro.observe(containerEl);
            isChartInited = true;

            // 체크박스 이벤트 바인딩
            document.getElementById('chkSma5').addEventListener('change', updateIndicators);
            document.getElementById('chkSma20').addEventListener('change', updateIndicators);
            document.getElementById('chkSma60').addEventListener('change', updateIndicators);
            document.getElementById('chkBB').addEventListener('change', updateIndicators);
            document.getElementById('chkRsi').addEventListener('change', updateIndicators);
          }

          function calcSMA(data, period) {
            var res = [];
            for (var i = 0; i < data.length; i++) {
              if (i < period - 1) continue;
              var sum = 0;
              for (var j = 0; j < period; j++) sum += data[i - j].close;
              res.push({ time: data[i].time, value: sum / period });
            }
            return res;
          }
          function calcBB(data, period, stdDev) {
            var upper = [], lower = [], basis = [];
            for (var i = 0; i < data.length; i++) {
              if (i < period - 1) continue;
              var sum = 0;
              for (var j = 0; j < period; j++) sum += data[i - j].close;
              var avg = sum / period;
              var sumSq = 0;
              for (var j = 0; j < period; j++) { var diff = data[i - j].close - avg; sumSq += diff * diff; }
              var dev = Math.sqrt(sumSq / period);
              upper.push({ time: data[i].time, value: avg + stdDev * dev });
              lower.push({ time: data[i].time, value: avg - stdDev * dev });
              basis.push({ time: data[i].time, value: avg });
            }
            return { upper: upper, lower: lower, basis: basis };
          }
          function calcRSI(data, period) {
            var res = []; var gains = 0, losses = 0;
            for (var i = 1; i < data.length; i++) {
              var diff = data[i].close - data[i-1].close;
              if (i <= period) { if (diff >= 0) gains += diff; else losses -= diff; }
              if (i === period) {
                var rs = (losses === 0) ? 100 : (gains / period) / (losses / period);
                res.push({ time: data[i].time, value: 100 - (100 / (1 + rs)) });
              } else if (i > period) {
                var gain = diff >= 0 ? diff : 0; var loss = diff < 0 ? -diff : 0;
                gains = (gains * (period - 1) + gain) / period; losses = (losses * (period - 1) + loss) / period;
                var rs = losses === 0 ? 100 : gains / losses;
                res.push({ time: data[i].time, value: losses === 0 ? 100 : 100 - (100 / (1 + rs)) });
              }
            }
            return res;
          }

          function updateIndicators() {
            if (!lwChart || currentData.length === 0) return;
            var cData = currentData;
            
            // SMA
            if (document.getElementById('chkSma5').checked) {
              if(!sma5Series) sma5Series = lwChart.addLineSeries({ color: '#f39c12', lineWidth: 1, crosshairMarkerVisible: false });
              sma5Series.setData(calcSMA(cData, 5));
            } else if (sma5Series) { lwChart.removeSeries(sma5Series); sma5Series = null; }
            
            if (document.getElementById('chkSma20').checked) {
              if(!sma20Series) sma20Series = lwChart.addLineSeries({ color: '#27ae60', lineWidth: 1, crosshairMarkerVisible: false });
              sma20Series.setData(calcSMA(cData, 20));
            } else if (sma20Series) { lwChart.removeSeries(sma20Series); sma20Series = null; }

            if (document.getElementById('chkSma60').checked) {
              if(!sma60Series) sma60Series = lwChart.addLineSeries({ color: '#8e44ad', lineWidth: 1, crosshairMarkerVisible: false });
              sma60Series.setData(calcSMA(cData, 60));
            } else if (sma60Series) { lwChart.removeSeries(sma60Series); sma60Series = null; }

            // BB
            if (document.getElementById('chkBB').checked) {
              if(!bbUpper) {
                bbUpper = lwChart.addLineSeries({ color: 'rgba(52,152,219,0.4)', lineWidth: 1, crosshairMarkerVisible: false });
                bbLower = lwChart.addLineSeries({ color: 'rgba(52,152,219,0.4)', lineWidth: 1, crosshairMarkerVisible: false });
                bbBasis = lwChart.addLineSeries({ color: 'rgba(52,152,219,0.7)', lineWidth: 1, lineStyle: 2, crosshairMarkerVisible: false });
              }
              var bb = calcBB(cData, 20, 2);
              bbUpper.setData(bb.upper); bbLower.setData(bb.lower); bbBasis.setData(bb.basis);
            } else if (bbUpper) { lwChart.removeSeries(bbUpper); lwChart.removeSeries(bbLower); lwChart.removeSeries(bbBasis); bbUpper = null; }

            // RSI
            if (document.getElementById('chkRsi').checked) {
              if(!rsiSeries) {
                rsiSeries = lwChart.addLineSeries({ color: '#e74c3c', lineWidth: 1, priceScaleId: 'rsi' });
                lwChart.priceScale('rsi').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
                lwChart.priceScale('right').applyOptions({ scaleMargins: { top: 0.05, bottom: 0.4 } });
                lwChart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.65, bottom: 0.25 } });
              }
              rsiSeries.setData(calcRSI(cData, 14));
            } else {
              if (rsiSeries) { lwChart.removeSeries(rsiSeries); rsiSeries = null; }
              lwChart.priceScale('right').applyOptions({ scaleMargins: { top: 0.1, bottom: 0.3 } });
              lwChart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });
            }
          }

          function renderChartData(chartItems, tf) {
            if (!isChartInited) initChart();
            if (!chartItems || chartItems.length === 0) return;
            
            // 정렬
            chartItems.sort(function(a, b) {
               var tA = a.stck_bsop_date + (a.stck_cntg_hour || "");
               var tB = b.stck_bsop_date + (b.stck_cntg_hour || "");
               return tA.localeCompare(tB);
            });

            var aggregatedData = [];
            var mergeCount = 1;
            if (tf === "5") mergeCount = 5;
            if (tf === "10") mergeCount = 10;

            var tempCandle = null;
            var tempVol = 0;

            for (var i = 0; i < chartItems.length; i++) {
              var item = chartItems[i];
              var open = parseFloat(item.stck_oprc), high = parseFloat(item.stck_hgpr), low = parseFloat(item.stck_lwpr), close = parseFloat(item.stck_prpr || item.stck_clpr || 0), vol = parseFloat(item.cntg_vol || item.acml_vol || 0);
              
              var dateStr = item.stck_bsop_date;
              var isMin = !!item.stck_cntg_hour;
              var ts;
              if (isMin) {
                var hr = item.stck_cntg_hour;
                ts = new Date(dateStr.substring(0,4)+'-'+dateStr.substring(4,6)+'-'+dateStr.substring(6,8)+'T'+hr.substring(0,2)+':'+hr.substring(2,4)+':00+09:00').getTime() / 1000;
              } else {
                ts = dateStr.substring(0,4)+'-'+dateStr.substring(4,6)+'-'+dateStr.substring(6,8);
              }

              if (!tempCandle) {
                tempCandle = { time: ts, open: open, high: high, low: low, close: close };
                tempVol = vol;
              } else {
                tempCandle.high = Math.max(tempCandle.high, high);
                tempCandle.low = Math.min(tempCandle.low, low);
                tempCandle.close = close;
                tempVol += vol;
              }

              if ((i + 1) % mergeCount === 0 || i === chartItems.length - 1) {
                var color = (tempCandle.close >= tempCandle.open) ? 'rgba(255, 84, 112, 0.5)' : 'rgba(77, 158, 255, 0.5)';
                aggregatedData.push({
                  candle: { time: tempCandle.time, open: tempCandle.open, high: tempCandle.high, low: tempCandle.low, close: tempCandle.close },
                  volume: { time: tempCandle.time, value: tempVol, color: color }
                });
                tempCandle = null;
              }
            }

            var cData = [], vData = [], lData = [];
            for (var k=0; k<aggregatedData.length; k++) {
              cData.push(aggregatedData[k].candle);
              vData.push(aggregatedData[k].volume);
              lData.push({ time: aggregatedData[k].candle.time, value: aggregatedData[k].candle.close });
            }
            currentData = cData;

            candleSeries.setData(cData);
            lineSeries.setData(lData);
            volumeSeries.setData(vData);

            if (currentChartType === "candle") {
              candleSeries.applyOptions({ visible: true });
              lineSeries.applyOptions({ visible: false });
            } else {
              candleSeries.applyOptions({ visible: false });
              lineSeries.applyOptions({ visible: true });
            }

            updateIndicators();
            lwChart.timeScale().fitContent();
          }

          // 초기 렌더링
          if (data.chart && data.chart.items) renderChartData(data.chart.items, "D");

          // UI 이벤트 연동
          var tfBtns = document.querySelectorAll('.tf-btn');
          tfBtns.forEach(function(btn) {
            btn.addEventListener('click', function() {
              tfBtns.forEach(function(b) { b.style.background='#2a3550'; b.style.color='#a0b4d0'; });
              this.style.background='#ff5470'; this.style.color='#fff';
              
              var tf = this.getAttribute('data-tf');
              var apiTf = (tf === "5" || tf === "10") ? "1" : tf; // 서버엔 1분으로 요청 후 클라이언트 병합

              document.getElementById('chartLoading').style.display = 'inline-block';
              fetch(ctx + '/api/stock/info?type=details&code=' + encodeURIComponent(code) + '&timeframe=' + apiTf)
                .then(function(res) { return res.json(); })
                .then(function(d) {
                  document.getElementById('chartLoading').style.display = 'none';
                  if (d.chart && d.chart.items) renderChartData(d.chart.items, tf);
                })
                .catch(function() { document.getElementById('chartLoading').style.display = 'none'; });
            });
          });

          var typeRadios = document.querySelectorAll('input[name="chartType"]');
          typeRadios.forEach(function(r) {
            r.addEventListener('change', function() {
              currentChartType = this.value;
              if (currentChartType === "candle") {
                candleSeries.applyOptions({ visible: true });
                lineSeries.applyOptions({ visible: false });
              } else {
                candleSeries.applyOptions({ visible: false });
                lineSeries.applyOptions({ visible: true });
              }
            });
          });
        })
        .catch(function (err) {
          console.error(err);
          var errMsg = err ? (err.stack || err.message || String(err)) : "Unknown Error";
          detailsDiv.innerHTML = '<div style="color:#ff5470; text-align:center; padding:16px;">상세 정보를 불러오지 못했습니다.<br><br><span style="font-size:12px; color:#a0b4d0;">Error: ' + esc(errMsg) + '</span></div>';
        });
    });
  }

  function buildInfoRow(label, value) {
    return '<div><strong style="color:#a0b4d0;">' + label + ':</strong> ' + esc(value) + '</div>';
  }

  /* ───────────── 수집·분석 버튼 ───────────── */
  var collectBtn = document.getElementById('collectBtn');
  if (collectBtn) {
    collectBtn.addEventListener('click', function () {
      var btn = this;
      btn.disabled = true; btn.textContent = '수집 중…';
      fetch(ctx + '/collect/run', { method: 'POST', headers: { 'X-CSRF-Token': csrf } })
        .then(function () {
          setTimeout(function () {
            load(); btn.disabled = false; btn.textContent = '수집·분석 실행';
          }, 2500);
        })
        .catch(function () { btn.disabled = false; btn.textContent = '수집·분석 실행'; });
    });
  }

  /* ───────────── 이슈 필터·정렬 ───────────── */
  function renderFilteredIssues() {
    var filterEl = document.getElementById('issueFilter');
    var sortEl   = document.getElementById('issueSort');
    var filterVal = filterEl ? filterEl.value : 'ALL';
    var sortVal   = sortEl   ? sortEl.value   : 'IMPACT';

    var filtered = allIssuesData.filter(function (it) {
      if (filterVal === 'ALL') return true;
      if (filterVal === 'NEUTRAL' && (it.type === 'NEUTRAL' || it.type === 'MIXED')) return true;
      return it.type === filterVal;
    });

    filtered.sort(function (a, b) {
      if (sortVal === 'IMPACT') return Math.abs(b.score) - Math.abs(a.score) || b.dup - a.dup;
      if (sortVal === 'DUP')    return b.dup - a.dup || Math.abs(b.score) - Math.abs(a.score);
      return 0;
    });

    var el = document.getElementById('issues');
    if (el) el.innerHTML = filtered.map(issueRow).join('') || '<div class="empty">조건에 맞는 이슈가 없습니다.</div>';
  }

  var filterEl = document.getElementById('issueFilter');
  var sortEl   = document.getElementById('issueSort');
  if (filterEl) filterEl.addEventListener('change', renderFilteredIssues);
  if (sortEl)   sortEl.addEventListener('change',   renderFilteredIssues);

  /* ───────────── 프리미엄 기업정보 렌더링 ───────────── */
  function renderCompanyDetails(data) {
    var html = '';

    // 헬퍼: 통합 API 데이터에서 특정 코드 값 찾기
    function getIntegVal(code) {
      if (!data.integration || !data.integration.totalInfos) return '-';
      var item = data.integration.totalInfos.find(function(i) { return i.code === code; });
      return item ? item.value : '-';
    }

    var marketCap = getIntegVal('marketValue');
    var per = getIntegVal('per');
    var pbr = getIntegVal('pbr');
    var eps = getIntegVal('eps');
    var forRatio = getIntegVal('foreignRate');
    var w52High = getIntegVal('highPriceOf52Weeks');
    var w52Low = getIntegVal('lowPriceOf52Weeks');
    var divYield = getIntegVal('dividendYieldRatio');
    var cnsTarget = (data.integration && data.integration.consensusInfo && data.integration.consensusInfo.priceTargetMean) ? data.integration.consensusInfo.priceTargetMean + '원' : '-';
    var cnsRecomm = (data.integration && data.integration.consensusInfo && data.integration.consensusInfo.recommMean) ? data.integration.consensusInfo.recommMean + ' / 5.0' : '-';

    // 1. 투자지표 & 기업현황 (Grid Metric Cards)
    html += '<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px; margin-bottom:16px;">';
    var metrics = [
      { label: '시가총액', value: marketCap, icon: '💰' },
      { label: 'PER', value: per, icon: '📊' },
      { label: 'PBR', value: pbr, icon: '📈' },
      { label: 'EPS', value: eps, icon: '💵' },
      { label: '외국인 지분율', value: forRatio, icon: '🌍' },
      { label: '배당수익률', value: divYield, icon: '🎁' },
      { label: '52주 최고', value: w52High, icon: '🔥' },
      { label: '목표가 (컨센서스)', value: cnsTarget, icon: '🎯' }
    ];
    metrics.forEach(function(m) {
      html += '<div style="background:#2a3550; padding:12px; border-radius:8px; box-shadow:0 2px 4px rgba(0,0,0,0.1); display:flex; flex-direction:column; gap:6px;">'
            + '<span style="font-size:12px; color:#a0b4d0;">' + m.icon + ' ' + m.label + '</span>'
            + '<strong style="font-size:15px; color:#e0e6f0;">' + m.value + '</strong>'
            + '</div>';
    });
    html += '</div>';

    // 아코디언 스타일 정의
    var accStyle = 'background:#1e2a40; border-radius:8px; margin-bottom:10px; overflow:hidden; border:1px solid #2a3550;';
    var accHeaderStyle = 'padding:14px 16px; font-weight:700; font-size:14px; color:#e0e6f0; border-bottom:1px solid #2a3550; display:flex; align-items:center; gap:8px;';
    var accBodyStyle = 'padding:16px; font-size:13px; color:#c8d8e8; line-height:1.6;';

    // 2. 기업개요 (DART)
    html += '<div style="' + accStyle + '"><div style="' + accHeaderStyle + '">🏢 기업개요</div><div style="' + accBodyStyle + '">';
    if (data.company) {
      html += buildInfoRow('대표자', data.company.ceo_nm);
      html += buildInfoRow('설립일', data.company.est_dt);
      html += buildInfoRow('업종', data.company.induty_nm);
      html += buildInfoRow('주소', data.company.adres);
      if (data.company.hm_url) {
        html += '<div><strong style="color:#a0b4d0;">홈페이지:</strong> <a href="' + esc(data.company.hm_url) + '" target="_blank" style="color:#4d9eff;">' + esc(data.company.hm_url) + '</a></div>';
      }
    } else {
      html += '<div style="color:#7090b0;">기업개요 정보가 없습니다.</div>';
    }
    html += '</div></div>';

    // 3. 재무분석 (DART)
    html += '<div style="' + accStyle + '"><div style="' + accHeaderStyle + '">🧾 최근 재무분석</div><div style="' + accBodyStyle + '">';
    if (data.finance && data.finance.list && data.finance.list.length > 0) {
      html += '<table style="width:100%; text-align:right; border-collapse:collapse; margin-top:4px;">';
      html += '<tr style="border-bottom:1px solid #3d4e6e; color:#a0b4d0;"><th style="text-align:left; padding-bottom:8px;">항목</th><th style="padding-bottom:8px;">당기</th><th style="padding-bottom:8px;">전기</th></tr>';
      
      var fmap = {};
      data.finance.list.forEach(function(f) {
        if (!fmap[f.account_nm]) fmap[f.account_nm] = { thstrm: '-', frmtrm: '-' };
        fmap[f.account_nm].thstrm = Number(f.thstrm_amount).toLocaleString() || '-';
        fmap[f.account_nm].frmtrm = Number(f.frmtrm_amount).toLocaleString() || '-';
      });

      var allowedAccounts = ['매출액', '영업이익', '당기순이익', '자산총계', '부채총계', '자본총계'];
      allowedAccounts.forEach(function(acc) {
        if (fmap[acc]) {
          html += '<tr style="border-bottom:1px solid rgba(255,255,255,0.05);"><td style="text-align:left; padding:8px 0; color:#e0e6f0;">' + acc + '</td><td style="padding:8px 0;">' + fmap[acc].thstrm + '</td><td style="padding:8px 0; color:#a0b4d0;">' + fmap[acc].frmtrm + '</td></tr>';
        }
      });
      html += '</table><div style="font-size:11px; color:#7090b0; text-align:right; margin-top:6px;">* 단위: 원</div>';
    } else {
      html += '<div style="color:#7090b0;">재무 정보를 불러올 수 없습니다.</div>';
    }
    html += '</div></div>';

    // 4. 업종분석 (Naver)
    html += '<div style="' + accStyle + '"><div style="' + accHeaderStyle + '">🏭 동일 업종 비교</div><div style="' + accBodyStyle + '">';
    if (data.integration && data.integration.industryCompareInfo && data.integration.industryCompareInfo.length > 0) {
      html += '<div style="display:flex; flex-direction:column; gap:10px;">';
      data.integration.industryCompareInfo.forEach(function(ind) {
        var cColor = (ind.compareToPreviousPrice && ind.compareToPreviousPrice.name === 'RISING') ? '#ff5470' : (ind.compareToPreviousPrice && ind.compareToPreviousPrice.name === 'FALLING' ? '#4d9eff' : '#a0b4d0');
        var sign = (ind.compareToPreviousPrice && ind.compareToPreviousPrice.name === 'RISING') ? '+' : '';
        html += '<div style="display:flex; justify-content:space-between; padding:10px; background:rgba(0,0,0,0.2); border-radius:6px;">'
              + '<div><strong style="color:#e0e6f0; font-size:14px;">' + ind.stockName + '</strong></div>'
              + '<div style="text-align:right;"><div style="color:'+cColor+'; font-weight:700;">' + ind.closePrice + '원</div>'
              + '<div style="font-size:12px; color:'+cColor+';">' + sign + ind.fluctuationsRatio + '%</div></div>'
              + '</div>';
      });
      html += '</div>';
    } else {
      html += '<div style="color:#7090b0;">업종 비교 데이터가 없습니다.</div>';
    }
    html += '</div></div>';

    // 5. 섹터(테마) 분석
    html += '<div style="' + accStyle + '"><div style="' + accHeaderStyle + '">🧩 소속 섹터(테마) 동향</div><div style="' + accBodyStyle + '">';
    var currentCode = (data.company && data.company.corp_code) || ''; // Not entirely matching ticker, but let's match by name if possible
    var stockNameFromAnywhere = (data.integration && data.integration.stockName) || '';
    
    var mySectors = [];
    if (typeof allSectorsData !== 'undefined' && stockNameFromAnywhere) {
      allSectorsData.forEach(function(sec) {
        var isMember = sec.stocks.some(function(s) { return s.name.indexOf(stockNameFromAnywhere) !== -1 || stockNameFromAnywhere.indexOf(s.name) !== -1; });
        if (isMember) mySectors.push(sec);
      });
    }

    if (mySectors.length > 0) {
      html += '<div style="display:flex; flex-wrap:wrap; gap:8px;">';
      mySectors.forEach(function(sec) {
        var avg = sec.avg || 0;
        var bg = avg > 0 ? 'rgba(255,84,112,0.1)' : 'rgba(77,158,255,0.1)';
        var tc = avg > 0 ? '#ff5470' : '#4d9eff';
        html += '<div style="padding:6px 12px; border-radius:16px; background:'+bg+'; color:'+tc+'; font-size:12px; font-weight:700;">'
              + sec.name + ' (' + (avg > 0 ? '+' : '') + avg.toFixed(2) + '%)'
              + '</div>';
      });
      html += '</div>';
    } else {
      html += '<div style="color:#7090b0;">관련 테마/섹터 정보를 찾을 수 없습니다.</div>';
    }
    html += '</div></div>';

    // 6. ESG 항목 (준비중)
    html += '<div style="' + accStyle + '"><div style="' + accHeaderStyle + '">🌱 ESG 등급</div><div style="' + accBodyStyle + '">';
    html += '<div style="color:#7090b0;">ESG 데이터는 현재 준비 중입니다. (안정적인 데이터 프로바이더 연동 필요)</div>';
    html += '</div></div>';

    return html;
  }

  /* ───────────── 실시간 업데이트 (15초 주기) ───────────── */
  function refreshRealtimeData() {
    // 거시경제 지표 갱신
    fetch(ctx + '/api/macro/prices')
      .then(function(r) { return r.json(); })
      .then(function(res) {
        var macroData = res.prices || {};
        renderMacro(lastMacroSignals, macroData);
      })
      .catch(function(){});

    // 표시된 종목 가격 갱신 (이미 한 번 로드된 종목 대상)
    var container = document.getElementById('stockListContainer');
    if (container) {
      var rows = container.querySelectorAll('.stock-row[data-loaded="true"]');
      rows.forEach(function(row) {
        if (fetchQueue.indexOf(row) === -1) {
          fetchQueue.push(row);
        }
      });
      processFetchQueue();
    }
  }

  // 15초마다 실시간 갱신 실행
  setInterval(refreshRealtimeData, 15000);

  load();
})();
