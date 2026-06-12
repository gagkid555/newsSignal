USE newssignal_stock;

DELETE FROM news_sector_map 
WHERE sector_id IN (
    SELECT id FROM sector_master 
    WHERE sector_name NOT IN (
        '반도체', '바이오', '2차전지', '자동차', '조선', '방산', '금융', '원전',
        '코스피', '코스닥', '나스닥', '환율', '금리', '지수', '거시경제',
        '유가', '금', '은', '달러', 'HBM', 'AI'
    )
);

DELETE FROM sector_master 
WHERE sector_name NOT IN (
    '반도체', '바이오', '2차전지', '자동차', '조선', '방산', '금융', '원전',
    '코스피', '코스닥', '나스닥', '환율', '금리', '지수', '거시경제',
    '유가', '금', '은', '달러', 'HBM', 'AI'
);
