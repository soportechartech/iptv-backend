# Media3 y OkHttp traen sus propias reglas. Se conservan los modelos por si se depuran con reflexión.
-keep class com.astraltv.app.** { *; }
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
