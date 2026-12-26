# DokKodi mobile

App Expo / React Native (style avec NativeWind), construite pour Android.
Depuis la racine du dépôt, dans le shell Nix (y entrer dans un terminal
installe le SDK Android la première fois et demande d'accepter les licences de
Google) :

```bash
just mobile-start    # serveur de dev Expo
just mobile-android  # lancer sur un appareil ou un émulateur
just mobile-apk      # APK de release
just mobile-check    # eslint, prettier, tsc, jest
```

`mobile/android` est généré par `expo prebuild` et ignoré par git.
