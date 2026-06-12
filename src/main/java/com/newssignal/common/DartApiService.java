package com.newssignal.common;

import com.google.gson.Gson;
import com.google.gson.JsonObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class DartApiService {

    private static DartApiService instance;

    private String apiKey;
    private final Map<String, String> stockToCorpMap = new HashMap<>();
    private boolean initialized = false;

    private static class CacheEntry<T> {
        T data;
        long expiry;
        CacheEntry(T data, long expiry) {
            this.data = data;
            this.expiry = expiry;
        }
    }

    private final ConcurrentHashMap<String, CacheEntry<JsonObject>> companyCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CacheEntry<JsonObject>> financeCache = new ConcurrentHashMap<>();

    // 캐시 만료시간 (24시간)
    private static final long CACHE_TTL = 24 * 60 * 60 * 1000L; 

    private DartApiService() {
        this.apiKey = System.getenv("DART_API_KEY");
    }

    public static synchronized DartApiService getInstance() {
        if (instance == null) {
            instance = new DartApiService();
        }
        return instance;
    }

    private synchronized void initMapping() {
        if (initialized) return;
        if (apiKey == null || apiKey.trim().isEmpty()) {
            System.err.println("[DART] DART_API_KEY is not set.");
            return;
        }

        System.out.println("[DART] Downloading corpCode.xml.zip...");
        String urlStr = "https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=" + apiKey;
        try {
            URL url = new URL(urlStr);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(30000);

            try (ZipInputStream zis = new ZipInputStream(conn.getInputStream())) {
                ZipEntry entry;
                while ((entry = zis.getNextEntry()) != null) {
                    if (entry.getName().endsWith(".xml")) {
                        BufferedReader reader = new BufferedReader(new InputStreamReader(zis, "UTF-8"));
                        String line;
                        String corpCode = null;
                        String stockCode = null;

                        while ((line = reader.readLine()) != null) {
                            if (line.contains("<corp_code>")) {
                                corpCode = extractText(line, "<corp_code>", "</corp_code>");
                            } else if (line.contains("<stock_code>")) {
                                stockCode = extractText(line, "<stock_code>", "</stock_code>");
                            } else if (line.contains("</list>")) {
                                if (corpCode != null && stockCode != null && stockCode.trim().length() == 6) {
                                    stockToCorpMap.put(stockCode.trim(), corpCode.trim());
                                }
                                corpCode = null;
                                stockCode = null;
                            }
                        }
                    }
                }
            }
            initialized = true;
            System.out.println("[DART] Mapping loaded. Count: " + stockToCorpMap.size());
        } catch (Exception e) {
            System.err.println("[DART] Error initializing mapping: " + e.getMessage());
        }
    }

    private String extractText(String line, String startTag, String endTag) {
        int start = line.indexOf(startTag);
        int end = line.indexOf(endTag);
        if (start != -1 && end != -1 && end > start) {
            return line.substring(start + startTag.length(), end);
        }
        return null;
    }

    public JsonObject getCompanyInfo(String stockCode) {
        CacheEntry<JsonObject> entry = companyCache.get(stockCode);
        if (entry != null && System.currentTimeMillis() < entry.expiry) {
            return entry.data;
        }

        if (!initialized) {
            initMapping();
        }
        String corpCode = stockToCorpMap.get(stockCode);
        if (corpCode == null) {
            return null;
        }

        String urlStr = "https://opendart.fss.or.kr/api/company.json?crtfc_key=" + apiKey + "&corp_code=" + corpCode;
        try {
            URL url = new URL(urlStr);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);

            try (InputStreamReader isr = new InputStreamReader(conn.getInputStream(), "UTF-8")) {
                Gson gson = new Gson();
                JsonObject response = gson.fromJson(isr, JsonObject.class);
                if (response.has("status") && "000".equals(response.get("status").getAsString())) {
                    companyCache.put(stockCode, new CacheEntry<>(response, System.currentTimeMillis() + CACHE_TTL));
                    return response;
                }
            }
        } catch (Exception e) {
            System.err.println("[DART] Error fetching company info: " + e.getMessage());
        }
        return null;
    }

    public JsonObject getFinanceInfo(String stockCode) {
        CacheEntry<JsonObject> entry = financeCache.get(stockCode);
        if (entry != null && System.currentTimeMillis() < entry.expiry) {
            return entry.data;
        }

        if (!initialized) {
            initMapping();
        }
        String corpCode = stockToCorpMap.get(stockCode);
        if (corpCode == null) {
            return null;
        }

        int currentYear = java.time.LocalDate.now().getYear();
        int currentMonth = java.time.LocalDate.now().getMonthValue();
        int bsnsYear = (currentMonth < 4) ? currentYear - 2 : currentYear - 1;

        String urlStr = "https://opendart.fss.or.kr/api/fnlttSinglAcnt.json?crtfc_key=" + apiKey 
                      + "&corp_code=" + corpCode + "&bsns_year=" + bsnsYear + "&reprt_code=11011";
        try {
            URL url = new URL(urlStr);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);

            try (InputStreamReader isr = new InputStreamReader(conn.getInputStream(), "UTF-8")) {
                Gson gson = new Gson();
                JsonObject response = gson.fromJson(isr, JsonObject.class);
                if (response.has("status") && "000".equals(response.get("status").getAsString())) {
                    financeCache.put(stockCode, new CacheEntry<>(response, System.currentTimeMillis() + CACHE_TTL));
                    return response;
                }
            }
        } catch (Exception e) {
            System.err.println("[DART] Error fetching finance info: " + e.getMessage());
        }
        return null;
    }
}
