# Arti365 - Frontend

Bu proje Arti365 API'si ile etkileşim kurmak için oluşturulmuş tek sayfalık bir web arayüzüdür. SignalR üzerinden realtime bildirimleri destekler ve SignalR tarafında bağlantı koparsa HTTP ile durumu sorgulamaya devam eder.

## Gereksinimler

- Docker ve Docker Compose (v2)

## Docker Compose ile Kurulum

1. `.env` dosyası içeriği:

   ```
   VITE_API_BASE_URL=http://localhost:8080
   VITE_ARTI365_BASIC_AUTH_API_KEY=<arti365_api_key>
   ```

2. Projeyi Docker üzerinden başlatmak için:

   ```
   docker compose up -d --build
   ```

## Mimari

İş akışının tamamı `App.jsx` dosyasından yönetilmektedir.

---

Başarılı işlem akışını gösteren örnek:

![Job oluşturma başarılı akışı](docs/Create%20-%20Done.gif)

Başarısız işlem akışını gösteren örnek:

![Job oluşturma başarısız akışı](docs/Create%20-%20Failed.gif)
