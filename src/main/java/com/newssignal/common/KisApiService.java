package com.newssignal.common;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class KisApiService {

    private static KisApiService instance;

    private String appKey;
    private String appSecret;
    private String apiUrl;
    private String accessToken = null;
    private long tokenExpiry = 0;
    private final Gson gson = new Gson();

    private static class CacheEntry<T> {
        T data;
        long expiry;
        CacheEntry(T data, long expiry) {
            this.data = data;
            this.expiry = expiry;
        }
    }

    private final ConcurrentHashMap<String, CacheEntry<JsonObject>> currentPriceCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CacheEntry<JsonArray>> chartCache = new ConcurrentHashMap<>();

    private KisApiService() {
        this.appKey = System.getenv("KIS_APP_KEY");
        this.appSecret = System.getenv("KIS_APP_SECRET");
        this.apiUrl = "https://openapi.koreainvestment.com:9443";
    }

    public static synchronized KisApiService getInstance() {
        if (instance == null) {
            instance = new KisApiService();
        }
        return instance;
    }

    public synchronized void refreshTokenIfNeeded() throws Exception {
        if (appKey == null || appSecret == null || appKey.trim().isEmpty()) {
            throw new RuntimeException("KIS APP_KEY or APP_SECRET is not set.");
        }

        if (accessToken != null && System.currentTimeMillis() < tokenExpiry) {
            return;
        }

        URL url = new URL(apiUrl + "/oauth2/tokenP");
        HttpURLConnection httpConn = (HttpURLConnection) url.openConnection();
        httpConn.setRequestMethod("POST");
        httpConn.setRequestProperty("Content-Type", "application/json; utf-8");
        httpConn.setConnectTimeout(5000);
        httpConn.setReadTimeout(5000);
        httpConn.setDoOutput(true);

        JsonObject req = new JsonObject();
        req.addProperty("grant_type", "client_credentials");
        req.addProperty("appkey", appKey);
        req.addProperty("appsecret", appSecret);

        try (OutputStream os = httpConn.getOutputStream()) {
            byte[] input = gson.toJson(req).getBytes(StandardCharsets.UTF_8);
            os.write(input, 0, input.length);
        }

        if (httpConn.getResponseCode() == 200) {
            try (InputStreamReader reader = new InputStreamReader(httpConn.getInputStream(), StandardCharsets.UTF_8)) {
                JsonObject responseJson = JsonParser.parseReader(reader).getAsJsonObject();
                this.accessToken = responseJson.get("access_token").getAsString();
                long expiresIn = responseJson.get("expires_in").getAsLong();
                this.tokenExpiry = System.currentTimeMillis() + (expiresIn * 1000) - 60000;
                System.out.println("[KIS] Access Token refreshed successfully.");
            }
        } else {
            System.err.println("[KIS] Failed to refresh KIS Token. HTTP Code: " + httpConn.getResponseCode());
            throw new RuntimeException("KIS token refresh failed");
        }
    }

    public JsonObject getStockPrice(String stockCode) {
        CacheEntry<JsonObject> entry = currentPriceCache.get(stockCode);
        if (entry != null && System.currentTimeMillis() < entry.expiry) {
            return entry.data;
        }

        try {
            refreshTokenIfNeeded();
            URL url = new URL(apiUrl + "/uapi/domestic-stock/v1/quotations/inquire-price?fid_cond_mrkt_div_code=J&fid_input_iscd=" + stockCode);
            HttpURLConnection httpConn = (HttpURLConnection) url.openConnection();
            httpConn.setRequestMethod("GET");
            httpConn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            httpConn.setRequestProperty("authorization", "Bearer " + accessToken);
            httpConn.setRequestProperty("appkey", appKey);
            httpConn.setRequestProperty("appsecret", appSecret);
            httpConn.setRequestProperty("tr_id", "FHKST01010100");
            httpConn.setConnectTimeout(5000);
            httpConn.setReadTimeout(5000);

            if (httpConn.getResponseCode() == 200) {
                try (InputStreamReader reader = new InputStreamReader(httpConn.getInputStream(), StandardCharsets.UTF_8)) {
                    JsonObject responseJson = JsonParser.parseReader(reader).getAsJsonObject();
                    if ("0".equals(responseJson.get("rt_cd").getAsString()) && responseJson.has("output")) {
                        JsonObject output = responseJson.getAsJsonObject("output");
                        // 5초 캐싱
                        currentPriceCache.put(stockCode, new CacheEntry<>(output, System.currentTimeMillis() + 5000));
                        return output;
                    }
                }
            } else {
                System.err.println("[KIS] Failed to fetch price for " + stockCode + ". HTTP Code: " + httpConn.getResponseCode());
            }
        } catch (Exception e) {
            System.err.println("[KIS] Error fetching price for stock: " + stockCode + " " + e.getMessage());
        }
        return null;
    }

    public JsonArray getChartPrices(String stockCode, String timeframe) {
        if (timeframe == null || timeframe.isEmpty()) timeframe = "D";
        String cacheKey = stockCode + "_" + timeframe;
        CacheEntry<JsonArray> entry = chartCache.get(cacheKey);
        if (entry != null && System.currentTimeMillis() < entry.expiry) {
            return entry.data;
        }

        try {
            refreshTokenIfNeeded();
            
            String reqUrl;
            String trId;
            boolean isMinute = "1".equals(timeframe);
            
            if (isMinute) {
                // 분봉 (FHKST03010200)
                reqUrl = apiUrl + "/uapi/domestic-stock/v1/quotations/inquire-time-itemchartprice" +
                        "?FID_ETC_CLS_CODE=&FID_COND_MRKT_DIV_CODE=J&FID_INPUT_ISCD=" + stockCode +
                        "&FID_INPUT_HOUR_1=153000&FID_PW_DATA_INCU_YN=Y";
                trId = "FHKST03010200";
            } else {
                // 일/주/월봉 (FHKST03010100)
                reqUrl = apiUrl + "/uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice" +
                        "?FID_COND_MRKT_DIV_CODE=J&FID_INPUT_ISCD=" + stockCode +
                        "&FID_INPUT_DATE_1=20200101&FID_INPUT_DATE_2=20400101&FID_PERIOD_DIV_CODE=" + timeframe + "&FID_ORG_ADJ_PRC=0";
                trId = "FHKST03010100";
            }
            
            URL url = new URL(reqUrl);
            HttpURLConnection httpConn = (HttpURLConnection) url.openConnection();
            httpConn.setRequestMethod("GET");
            httpConn.setRequestProperty("Content-Type", "application/json; utf-8");
            httpConn.setRequestProperty("authorization", "Bearer " + accessToken);
            httpConn.setRequestProperty("appkey", appKey);
            httpConn.setRequestProperty("appsecret", appSecret);
            httpConn.setRequestProperty("tr_id", trId);
            httpConn.setConnectTimeout(5000);
            httpConn.setReadTimeout(5000);

            if (httpConn.getResponseCode() == 200) {
                try (InputStreamReader reader = new InputStreamReader(httpConn.getInputStream(), StandardCharsets.UTF_8)) {
                    JsonObject responseJson = JsonParser.parseReader(reader).getAsJsonObject();
                    if ("0".equals(responseJson.get("rt_cd").getAsString()) && responseJson.has("output2")) {
                        JsonArray output2 = responseJson.getAsJsonArray("output2");
                        
                        // 분봉은 100개 제한 등은 프론트에서 처리하거나 그대로 보냄
                        // 60초 캐싱
                        chartCache.put(cacheKey, new CacheEntry<>(output2, System.currentTimeMillis() + 60000));
                        return output2;
                    } else {
                        System.err.println("[KIS] Chart API logic error: " + responseJson.toString());
                    }
                }
            } else {
                java.io.InputStream es = httpConn.getErrorStream();
                if (es != null) {
                    try (java.io.BufferedReader br = new java.io.BufferedReader(new InputStreamReader(es, StandardCharsets.UTF_8))) {
                        StringBuilder sb = new StringBuilder();
                        String line;
                        while ((line = br.readLine()) != null) sb.append(line);
                        System.err.println("[KIS] Failed to fetch " + timeframe + " chart for " + stockCode + ". HTTP Code: " + httpConn.getResponseCode() + " Body: " + sb.toString());
                    }
                } else {
                    System.err.println("[KIS] Failed to fetch " + timeframe + " chart for " + stockCode + ". HTTP Code: " + httpConn.getResponseCode());
                }
            }
        } catch (Exception e) {
            System.err.println("[KIS] Error fetching " + timeframe + " chart for stock: " + stockCode + " " + e.getMessage());
        }
        return null;
    }
}
