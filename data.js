/* 피크테이블 주방·홀 통합 도면 — 기물 카탈로그 / 매장 프리셋 / 표준 배치 데이터
 * 단위: mm, 원. 좌표: x 오른쪽, y 아래(평면 기준). rot: 시계방향 0 / 90 / 180 / 270.
 * front(기물 앞면): rot 0 → +y(아래), 90 → -x(왼쪽), 180 → -y(위), 270 → +x(오른쪽)
 * zone: kitchen | hall | obstacle(기둥·죽는 공간 — 견적 제외 0원)
 * kw: 소비전력(kW, 실무 추정치) · gas: '도시가스' | 'LPG' | '' (가스 열기구 연료) · hood: 배기후드 필요 여부
 * seats: 좌석 수 (테이블·좌석류만 0보다 큼)
 * 모든 기물은 w(가로) × d(깊이) × h(높이) mm 를 가집니다.
 *
 * [단가] 주방 설비 신품 단가는 「순삭곱창 구의점 주방집기 견적서 (한미에프앤씨)」 실견적가(VAT 별도)를 반영.
 *        quote: 'hanmi' 표시가 있는 항목이 실견적가이고, 나머지(일반 화구·냉장·세척·작업대, 홀 가구, 기둥)는
 *        예상가입니다. 중고가(usedPrice)는 신품가 대비 약 50~60% 수준의 예상가입니다.
 *        단가는 이 파일의 CATALOG newPrice/usedPrice만 바꾸면 한꺼번에 교체됩니다.
 * [견적서 참고] 설치·운반비(수도권 2인) 250,000원 · 국산 수전 60,000원 · VAT 10% 별도
 */
(function () {
  'use strict';

  var CATS = [
    { id: 'heat', label: '열기구·조리', short: '열기구' },
    { id: 'cold', label: '냉장·냉동', short: '냉장' },
    { id: 'wash', label: '세척·작업·배식', short: '세척·작업' },
    { id: 'seating', label: '테이블·좌석', short: '좌석' },
    { id: 'hallop', label: '홀 운영 집기', short: '홀 집기' },
    { id: 'obs', label: '기둥·죽는 공간', short: '기둥' }
  ];

  /* w: 가로(앞면 폭), d: 깊이(앞뒤), h: 높이 */
  var CATALOG = [
    // ── 주방 : 열기구 / 조리 ──
    { id: 'grang5', name: '5구렌지 시그마버너', short: '5구렌지', cat: 'heat', zone: 'kitchen', seats: 0, w: 1800, d: 600, h: 850, newPrice: 845000, usedPrice: 465000, kw: 0.05, gas: '도시가스', hood: true, power: '도시가스 · 5구 · 한미 견적', quote: 'hanmi' },
    { id: 'gasrange2', name: '2구 가스렌지', short: '가스렌지 2구', cat: 'heat', zone: 'kitchen', seats: 0, w: 900, d: 700, h: 800, newPrice: 780000, usedPrice: 380000, kw: 0.05, gas: 'LPG', hood: true, power: '가스 LPG · 2구 · 예상가' },
    { id: 'gantaek', name: '3구 가스 간택기', short: '간택기 3구', cat: 'heat', zone: 'kitchen', seats: 0, w: 1200, d: 750, h: 800, newPrice: 1450000, usedPrice: 650000, kw: 0.1, gas: 'LPG', hood: true, power: '가스 LPG · 3구 · 예상가' },
    { id: 'range2', name: '2구 낮은렌지', short: '낮은렌지 2구', cat: 'heat', zone: 'kitchen', seats: 0, w: 900, d: 750, h: 800, newPrice: 980000, usedPrice: 440000, kw: 0.05, gas: 'LPG', hood: true, power: '가스 LPG · 2구 · 예상가' },
    { id: 'lowrange1', name: '1구 낮은렌지', short: '낮은렌지 1구', cat: 'heat', zone: 'kitchen', seats: 0, w: 600, d: 600, h: 800, newPrice: 520000, usedPrice: 250000, kw: 0.05, gas: 'LPG', hood: true, power: '가스 LPG · 1구 · 예상가' },
    { id: 'griddle900', name: '그리들(철판) 900', short: '그리들 900', cat: 'heat', zone: 'kitchen', seats: 0, w: 900, d: 700, h: 800, newPrice: 890000, usedPrice: 430000, kw: 0.05, gas: 'LPG', hood: true, power: '가스 LPG · 철판 · 예상가' },
    { id: 'fryer2', name: '2조 튀김기', short: '튀김기 2조', cat: 'heat', zone: 'kitchen', seats: 0, w: 600, d: 700, h: 800, newPrice: 1350000, usedPrice: 600000, kw: 0.1, gas: 'LPG', hood: true, power: '가스 LPG · 2조 · 예상가' },
    { id: 'efryer1', name: '전기튀김기 1조', short: '전기튀김 1조', cat: 'heat', zone: 'kitchen', seats: 0, w: 400, d: 600, h: 800, newPrice: 620000, usedPrice: 300000, kw: 2.3, gas: '', hood: true, power: '전기 2.3kW · 1조 · 예상가' },

    // ── 주방 : 냉장 / 냉동 ──
    { id: 'box45', name: '45박스 냉장냉동고 수직형', short: '45박스 냉동', cat: 'cold', zone: 'kitchen', seats: 0, w: 1260, d: 850, h: 1900, newPrice: 1400000, usedPrice: 790000, kw: 0.8, gas: '', hood: false, power: '전기 · 메탈/디지털 · 한미 견적', quote: 'hanmi' },
    { id: 'box45top', name: '45박스 상부선반/상판타공', short: '45박스 상부선반', cat: 'cold', zone: 'kitchen', seats: 0, w: 1260, d: 700, h: 150, newPrice: 170000, usedPrice: 95000, kw: 0, gas: '', hood: false, power: '없음 · 한미 견적', quote: 'hanmi' },
    { id: 'box25', name: '25박스 냉장냉동고', short: '25박스 냉동', cat: 'cold', zone: 'kitchen', seats: 0, w: 650, d: 800, h: 1800, newPrice: 980000, usedPrice: 490000, kw: 0.5, gas: '', hood: false, power: '전기 · 메탈/디지털 · 예상가' },
    { id: 'banchan1200', name: '반찬냉장고 올밧드 1200', short: '반찬냉장 1200', cat: 'cold', zone: 'kitchen', seats: 0, w: 1200, d: 700, h: 850, newPrice: 805000, usedPrice: 445000, kw: 0.35, gas: '', hood: false, power: '전기 · 메탈/디지털 · 한미 견적', quote: 'hanmi' },
    { id: 'banchan900', name: '반찬냉장고 올밧드 900', short: '반찬냉장 900', cat: 'cold', zone: 'kitchen', seats: 0, w: 900, d: 700, h: 850, newPrice: 750000, usedPrice: 415000, kw: 0.3, gas: '', hood: false, power: '전기 · 메탈/디지털 · 한미 견적', quote: 'hanmi' },
    { id: 'tblfridge1500', name: '테이블 냉장고 1500', short: '테이블 냉장 1500', cat: 'cold', zone: 'kitchen', seats: 0, w: 1500, d: 700, h: 850, newPrice: 980000, usedPrice: 480000, kw: 0.35, gas: '', hood: false, power: '전기 · 1500 · 예상가' },
    { id: 'tblfreezer1200', name: '테이블 냉동고 1200', short: '테이블 냉동 1200', cat: 'cold', zone: 'kitchen', seats: 0, w: 1200, d: 700, h: 850, newPrice: 1050000, usedPrice: 520000, kw: 0.4, gas: '', hood: false, power: '전기 · 1200 · 예상가' },
    { id: 'ice', name: '제빙기', short: '제빙기', cat: 'cold', zone: 'kitchen', seats: 0, w: 500, d: 600, h: 950, newPrice: 1500000, usedPrice: 730000, kw: 0.5, gas: '', hood: false, power: '전기 · 420W · 예상가' },

    // ── 주방 : 세척 / 작업 / 배식 ──
    { id: 'sink2', name: '2조세정대 1200', short: '2조세정대', cat: 'wash', zone: 'kitchen', seats: 0, w: 1200, d: 600, h: 850, newPrice: 200000, usedPrice: 110000, kw: 0, gas: '', hood: false, power: '급수·배수 · 수전 별도 60,000원 · 한미 견적', quote: 'hanmi' },
    { id: 'sink1', name: '1조 세정대 700', short: '1조 세정대', cat: 'wash', zone: 'kitchen', seats: 0, w: 700, d: 600, h: 850, newPrice: 150000, usedPrice: 80000, kw: 0, gas: '', hood: false, power: '급수·배수 · 수전 별도 60,000원 · 예상가' },
    { id: 'dishwasher', name: '식기세척기', short: '식세기', cat: 'wash', zone: 'kitchen', seats: 0, w: 650, d: 650, h: 1350, newPrice: 1320000, usedPrice: 730000, kw: 3.5, gas: '', hood: false, power: '전기 · 한미 견적', quote: 'hanmi' },
    { id: 'work1500', name: '2단 작업대 1500', short: '작업대 1500', cat: 'wash', zone: 'kitchen', seats: 0, w: 1500, d: 700, h: 850, newPrice: 185000, usedPrice: 95000, kw: 0, gas: '', hood: false, power: '없음 · 예상가' },
    { id: 'work1200', name: '2단작업대 1200', short: '2단작업대 1200', cat: 'wash', zone: 'kitchen', seats: 0, w: 1200, d: 600, h: 850, newPrice: 155000, usedPrice: 85000, kw: 0, gas: '', hood: false, power: '없음 · 한미 견적', quote: 'hanmi' },
    { id: 'work900', name: '2단작업대 900', short: '2단작업대 900', cat: 'wash', zone: 'kitchen', seats: 0, w: 900, d: 600, h: 850, newPrice: 115000, usedPrice: 65000, kw: 0, gas: '', hood: false, power: '없음 · 한미 견적', quote: 'hanmi' },
    { id: 'work600', name: '2단작업대 600', short: '2단작업대 600', cat: 'wash', zone: 'kitchen', seats: 0, w: 600, d: 600, h: 850, newPrice: 95000, usedPrice: 50000, kw: 0, gas: '', hood: false, power: '없음 · 한미 견적', quote: 'hanmi' },
    { id: 'work400', name: '2단작업대 400', short: '2단작업대 400', cat: 'wash', zone: 'kitchen', seats: 0, w: 400, d: 600, h: 850, newPrice: 95000, usedPrice: 50000, kw: 0, gas: '', hood: false, power: '없음 · 한미 견적', quote: 'hanmi' },
    { id: 'rack1200', name: '다단 적재 선반 1200', short: '적재 선반 1200', cat: 'wash', zone: 'kitchen', seats: 0, w: 1200, d: 450, h: 1800, newPrice: 210000, usedPrice: 110000, kw: 0, gas: '', hood: false, power: '없음 · 4단 · 예상가' },
    { id: 'shelf', name: '2단상부선반 1200', short: '상부선반 1200', cat: 'wash', zone: 'kitchen', seats: 0, w: 1200, d: 350, h: 770, newPrice: 155000, usedPrice: 85000, kw: 0, gas: '', hood: false, power: '중간단 내경 35cm · 한미 견적', quote: 'hanmi' },
    { id: 'shelf900', name: '2단상부선반 900', short: '상부선반 900', cat: 'wash', zone: 'kitchen', seats: 0, w: 900, d: 350, h: 770, newPrice: 130000, usedPrice: 70000, kw: 0, gas: '', hood: false, power: '중간단 내경 35cm · 한미 견적', quote: 'hanmi' },
    { id: 'bus900', name: '퇴식대·잔반대 900', short: '퇴식대 900', cat: 'wash', zone: 'kitchen', seats: 0, w: 900, d: 600, h: 850, newPrice: 240000, usedPrice: 120000, kw: 0, gas: '', hood: false, power: '없음 · 상판+잔반구 · 예상가' },
    { id: 'pass1500', name: '배식대/픽업존', short: '배식대', cat: 'wash', zone: 'kitchen', seats: 0, w: 1500, d: 600, h: 900, newPrice: 460000, usedPrice: 210000, kw: 0, gas: '', hood: false, power: '없음 · 예상가' },

    // ── 홀 : 테이블 / 좌석 ──
    { id: 'table2', name: '2인 테이블', short: '2인 테이블', cat: 'seating', zone: 'hall', seats: 2, w: 700, d: 700, h: 720, newPrice: 180000, usedPrice: 70000, kw: 0, gas: '', hood: false, power: '없음 · 예상가' },
    { id: 'table4', name: '4인 테이블', short: '4인 테이블', cat: 'seating', zone: 'hall', seats: 4, w: 1200, d: 750, h: 720, newPrice: 260000, usedPrice: 110000, kw: 0, gas: '', hood: false, power: '없음 · 예상가' },
    { id: 'bartable', name: '바 테이블 2석', short: '바 2석', cat: 'seating', zone: 'hall', seats: 2, w: 1200, d: 450, h: 1050, newPrice: 210000, usedPrice: 90000, kw: 0, gas: '', hood: false, power: '없음 · 예상가' },
    { id: 'sofa2', name: '붙박이 소파 2인', short: '소파 2인', cat: 'seating', zone: 'hall', seats: 2, w: 1200, d: 550, h: 860, newPrice: 420000, usedPrice: 180000, kw: 0, gas: '', hood: false, power: '없음 · 예상가' },
    { id: 'bench', name: '웨이팅 벤치', short: '웨이팅 벤치', cat: 'seating', zone: 'hall', seats: 0, w: 1200, d: 400, h: 450, newPrice: 150000, usedPrice: 60000, kw: 0, gas: '', hood: false, power: '없음 · 예상가' },
    // ── 홀 : 운영 집기 ──
    { id: 'pos', name: 'POS·카운터', short: 'POS 카운터', cat: 'hallop', zone: 'hall', seats: 0, w: 1200, d: 600, h: 950, newPrice: 850000, usedPrice: 400000, kw: 0.2, gas: '', hood: false, power: '전기 · 200W · 예상가' },
    { id: 'kiosk', name: '키오스크 스탠드', short: '키오스크', cat: 'hallop', zone: 'hall', seats: 0, w: 500, d: 500, h: 1500, newPrice: 1200000, usedPrice: 650000, kw: 0.25, gas: '', hood: false, power: '전기 · 250W · 예상가' },
    { id: 'selfbar', name: '셀프바·반찬냉장', short: '셀프바', cat: 'hallop', zone: 'hall', seats: 0, w: 1200, d: 600, h: 1300, newPrice: 1350000, usedPrice: 620000, kw: 0.35, gas: '', hood: false, power: '전기 · 350W · 예상가' },
    { id: 'showcase', name: '주류 쇼케이스', short: '쇼케이스', cat: 'hallop', zone: 'hall', seats: 0, w: 650, d: 650, h: 1800, newPrice: 1100000, usedPrice: 520000, kw: 0.4, gas: '', hood: false, power: '전기 · 300W · 예상가' },
    { id: 'partition', name: '출입문·파티션', short: '파티션', cat: 'hallop', zone: 'hall', seats: 0, w: 1200, d: 250, h: 2000, newPrice: 320000, usedPrice: 150000, kw: 0, gas: '', hood: false, power: '없음 · 예상가' },

    // ── 기둥 · 죽는 공간 (실측 치수로 조정, 견적 0원) ──
    { id: 'col_sq', name: '사각 기둥', short: '사각 기둥', cat: 'obs', zone: 'obstacle', seats: 0, w: 500, d: 500, h: 2400, newPrice: 0, usedPrice: 0, kw: 0, gas: '', hood: false, power: '견적 제외 · 실측 치수로 조정' },
    { id: 'col_duct', name: '덕트·샤프트', short: '덕트', cat: 'obs', zone: 'obstacle', seats: 0, w: 800, d: 600, h: 2400, newPrice: 0, usedPrice: 0, kw: 0, gas: '', hood: false, power: '견적 제외 · 실측 치수로 조정' },
    { id: 'col_dead', name: '죽는 공간', short: '죽는 공간', cat: 'obs', zone: 'obstacle', seats: 0, w: 1000, d: 800, h: 300, newPrice: 0, usedPrice: 0, kw: 0, gas: '', hood: false, power: '견적 제외 · 실측 치수로 조정' }
  ];

  /* 표준 배치
   * 열기구·조리(핵심 설비)와 홀 테이블은 신품, 세척·작업·냉장류와 홀 집기는 중고 위주로 시작한다.
   * 주방 화구는 한미에프앤씨 구의점 견적서에 있던 일반 화구(5구렌지 시그마버너·3구 가스 간택기·2조 튀김기 등)로 구성한다.
   */
  function n(t, x, y, rot) { return { t: t, x: x, y: y, rot: rot || 0, cond: 'new' }; }
  function u(t, x, y, rot) { return { t: t, x: x, y: y, rot: rot || 0, cond: 'used' }; }

  var PRESETS = [
    {
      id: 'std20',
      name: '순삭곱창 20평 통합 (주방+홀)',
      w: 8000, h: 6500,
      cut: { kind: 'none' },
      door: { wall: 'bottom', a: 6100, b: 7200 },
      pass: { wall: 'none', a: 0, b: 0 },
      divider: { axis: 'x', at: 3000, a: 2400, b: 3900, side: 'left' },
      items: [
        // ── 주방 (0~3000 × 0~6500) ──
        n('gantaek', 0, 0, 0),
        n('grang5', 1200, 0, 0),
        n('fryer2', 1800, 800, 0),
        u('box45', 0, 900, 270),
        u('sink2', 0, 2280, 270),
        u('dishwasher', 0, 3600, 270),
        u('banchan900', 0, 4370, 270),
        u('ice', 0, 5600, 270),
        u('pass1500', 2400, 900, 90),
        u('shelf', 2650, 4100, 90),
        u('banchan1200', 1600, 5800, 180),
        // ── 홀 (3000~8000 × 0~6500) ──
        u('selfbar', 3000, 300, 270),
        n('showcase', 3800, 0, 0),
        u('sofa2', 5600, 0, 0),
        u('sofa2', 3000, 4300, 270),
        u('bartable', 7550, 500, 90),
        u('bartable', 7550, 2100, 90),
        n('table4', 3900, 1000, 0),
        n('table4', 5400, 1000, 0),
        n('table4', 3900, 4300, 0),
        n('table4', 5400, 4300, 0),
        u('table2', 3900, 2600, 0),
        u('table2', 4800, 2600, 0),
        u('table2', 5800, 2600, 0),
        u('pos', 3300, 5700, 180),
        u('bench', 4600, 6100, 180),
        u('kiosk', 7300, 5950, 180)
      ]
    },
    {
      id: 'cp15',
      name: '15평 컴팩트 통합 (주방+홀)',
      w: 6500, h: 5000,
      cut: { kind: 'none' },
      door: { wall: 'bottom', a: 4900, b: 5900 },
      pass: { wall: 'none', a: 0, b: 0 },
      divider: { axis: 'x', at: 2600, a: 2400, b: 3700, side: 'left' },
      items: [
        // ── 주방 (0~2600 × 0~5000) ──
        n('gantaek', 0, 0, 0),
        n('fryer2', 1200, 0, 0),
        u('box45', 0, 800, 270),
        u('sink2', 0, 2180, 270),
        u('dishwasher', 0, 3500, 270),
        u('ice', 0, 4270, 270),
        u('pass1500', 2000, 800, 90),
        u('banchan1200', 1400, 4300, 180),
        // ── 홀 (2600~6500 × 0~5000) ──
        u('selfbar', 2600, 200, 270),
        n('showcase', 3300, 0, 0),
        u('sofa2', 4800, 0, 0),
        n('bartable', 6050, 100, 90),
        n('table4', 3300, 900, 0),
        n('table4', 4800, 750, 0),
        u('table2', 2650, 3950, 0),
        u('table2', 3450, 3950, 0),
        u('kiosk', 6000, 4400, 180)
      ]
    },
    {
      id: 'std12',
      name: '순삭곱창 12평 표준 (주방 단독)',
      w: 4800, h: 3400,
      cut: { kind: 'none' },
      door: { wall: 'bottom', a: 0, b: 900 },
      pass: { wall: 'right', a: 800, b: 2100 },
      divider: null,
      items: [
        n('range2', 900, 0, 0),
        n('gantaek', 1800, 0, 0),
        n('grang5', 3000, 0, 0),
        n('fryer2', 900, 1150, 0),
        u('box45', 0, 0, 270),
        u('sink2', 0, 1300, 270),
        u('pass1500', 4200, 700, 90),
        u('shelf900', 4450, 2300, 90),
        u('banchan1200', 1500, 2700, 180),
        u('dishwasher', 2800, 2750, 180),
        u('ice', 3550, 2800, 180)
      ]
    },
    {
      id: 'exp15',
      name: '15평 확장형 (주방 단독)',
      w: 5800, h: 3800,
      cut: { kind: 'none' },
      door: { wall: 'bottom', a: 900, b: 1800 },
      pass: { wall: 'right', a: 1100, b: 2400 },
      divider: null,
      items: [
        n('gantaek', 900, 0, 0),
        n('range2', 2100, 0, 0),
        n('grang5', 3000, 0, 0),
        n('fryer2', 900, 1500, 0),
        u('work900', 4900, 0, 0),
        u('box45', 0, 0, 270),
        u('sink2', 0, 1400, 270),
        u('dishwasher', 0, 2750, 270),
        u('pass1500', 5200, 1000, 90),
        u('shelf', 5450, 2550, 90),
        u('work1200', 2000, 1550, 0),
        u('banchan900', 1900, 3100, 180),
        u('banchan1200', 3450, 3100, 180),
        u('ice', 4700, 3200, 180)
      ]
    },
    {
      id: 'small8',
      name: '소형 배달형 8평 (주방 단독)',
      w: 3800, h: 2800,
      cut: { kind: 'none' },
      door: { wall: 'bottom', a: 2100, b: 3000 },
      pass: { wall: 'right', a: 1400, b: 2700 },
      divider: null,
      items: [
        n('gantaek', 0, 0, 0),
        n('range2', 1200, 0, 0),
        n('lowrange1', 2100, 0, 0),
        u('box45', 2950, 0, 90),
        u('pass1500', 3200, 1300, 90),
        u('fryer2', 0, 1300, 270),
        u('banchan1200', 800, 2100, 180)
      ]
    },
    {
      id: 'large40',
      name: '순삭곱창 40평 대형 (주방+홀)',
      w: 12000, h: 11000,
      cut: { kind: 'none' },
      door: { wall: 'bottom', a: 9800, b: 10700 },
      pass: { wall: 'none', a: 0, b: 0 },
      divider: { axis: 'x', at: 4000, a: 6200, b: 7700, side: 'left' },
      items: [
        // ── 주방 (0~4000 × 0~11000) : 132㎡ 중 44㎡ ──
        // 열기구 라인 (상단)
        n('grang5', 0, 0, 0),
        n('gantaek', 1800, 0, 0),
        n('fryer2', 3000, 0, 0),
        n('griddle900', 0, 800, 0),
        n('gasrange2', 900, 800, 0),
        n('lowrange1', 1800, 800, 0),
        n('efryer1', 2400, 800, 0),
        // 좌측 벽면 (냉장 → 세척 → 반찬 → 선반)
        u('box45', 0, 1600, 270),
        u('box25', 0, 3000, 270),
        u('sink2', 0, 3800, 270),
        u('dishwasher', 0, 5150, 270),
        u('ice', 0, 5950, 270),
        u('banchan1200', 0, 6600, 270),
        u('banchan900', 0, 7950, 270),
        u('rack1200', 0, 9000, 270),
        // 우측 (가벽 쪽)
        u('tblfridge1500', 3300, 1800, 90),
        u('sink1', 3300, 3500, 90),
        u('pass1500', 3400, 4650, 90),
        u('shelf', 3650, 7800, 90),
        u('tblfreezer1200', 3300, 9200, 90),
        // 하단
        u('work1500', 900, 10300, 0),
        u('bus900', 2400, 10300, 0),
        // ── 홀 (4000~12000 × 0~11000) : 88㎡ ──
        u('selfbar', 4000, 300, 270),
        n('showcase', 4700, 0, 0),
        u('sofa2', 5600, 0, 0),
        u('sofa2', 7000, 0, 0),
        u('sofa2', 8400, 0, 0),
        n('kiosk', 11300, 0, 0),
        u('bartable', 11550, 1000, 90),
        u('bartable', 11550, 2400, 90),
        u('table2', 11300, 4200, 0),
        u('table2', 11300, 5600, 0),
        u('table2', 11300, 7000, 0),
        // 4인 테이블 5줄 × 3개 (x 5000·6500·8000)
        n('table4', 5000, 1000, 0), n('table4', 6500, 1000, 0), n('table4', 8000, 1000, 0),
        n('table4', 5000, 2650, 0), n('table4', 6500, 2650, 0), n('table4', 8000, 2650, 0),
        n('table4', 5000, 4300, 0), n('table4', 6500, 4300, 0), n('table4', 8000, 4300, 0),
        n('table4', 5000, 5950, 0), n('table4', 6500, 5950, 0), n('table4', 8000, 5950, 0),
        n('table4', 5000, 7600, 0), n('table4', 6500, 7600, 0), n('table4', 8000, 7600, 0),
        // 하단 (입구 쪽)
        u('bench', 8400, 10600, 180),
        u('pos', 10750, 10300, 180)
      ]
    }
  ];

  window.PTK_DATA = { CATS: CATS, CATALOG: CATALOG, PRESETS: PRESETS, DEFAULT_ROOM: { w: 8000, h: 6500, cut: { kind: 'none' }, door: { wall: 'bottom', a: 6100, b: 7200 }, pass: { wall: 'none', a: 0, b: 0 }, divider: { axis: 'x', at: 3000, a: 3300, b: 4700, side: 'left' } } };
})();
