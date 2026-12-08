# Publicar el backend con Tailscale Funnel (junto a ChaRTech)

En esta netbook ya está ChaRTech:
- Funnel `https://chartech.jaglion-caiman.ts.net` (puerto 443) → `http://127.0.0.1:8080`  ← **no tocar**
- ChaRTech escucha en el puerto 3000

El backend IPTV va **aparte**: escucha en `127.0.0.1:8090` y se publica en el puerto **8443** de Funnel.

```bash
sudo tailscale funnel --bg --https=8443 http://127.0.0.1:8090
tailscale funnel status
```

Tiene que quedar así (las dos líneas):
```
https://chartech.jaglion-caiman.ts.net (Funnel on)
|-- / proxy http://127.0.0.1:8080

https://chartech.jaglion-caiman.ts.net:8443 (Funnel on)
|-- / proxy http://127.0.0.1:8090
```

Prueba desde el celular con datos móviles: `https://chartech.jaglion-caiman.ts.net:8443/api/health` → `{"ok":true}`.
Y ChaRTech tiene que seguir abriendo igual en `https://chartech.jaglion-caiman.ts.net`.

**Importante:** no uses `tailscale funnel reset` ni `tailscale funnel off` sin `--https=8443`: borrarían también la publicación de ChaRTech.
Para sacar solo el IPTV: `sudo tailscale funnel --https=8443 off`.

En Sim, el secreto `IPTV_BACKEND_URL` es `https://chartech.jaglion-caiman.ts.net:8443` (sin barra al final).
