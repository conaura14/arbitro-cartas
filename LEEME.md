# Guiñotrón 3000 · el árbitro que no se deja sobornar

Árbitro de cartas para la baraja española.

Web app para el móvil: con la cámara en directo reconoce las cartas (modelo YOLO26s del trabajo de guiñote, exportado a ONNX) y lleva el marcador.

Juegos: **Guiñote** (bazas, cantes de 20/40 con confirmación, cambio del 7, últimas, de vueltas, juegos y cotos), **Brisca**, **Truc valenciano** (bazas y pardas automáticas, truc/retruc/quatre val/joc fora y envit con botones, a 12 pedres, 2 cames) y **Libre** (reconoce y suma con la tabla de valores que elijas, para cualquier otro juego).

## Cómo usarla
1. Abre la página en el móvil (tiene que ser **https**). La primera vez descarga el modelo (36 MB).
2. Elige juego, jugadores y nombres **en orden de juego** → «Abrir cámara y empezar».
3. Móvil fijo mirando a la mesa desde arriba. Guiñote/brisca: primero la muestra sola; cada baza se apunta cuando sus cartas llevan ~1 s quietas; retirad la baza antes de la siguiente.
4. Si la cámara se equivoca: Deshacer, Corregir muestra o Apuntar baza a mano.

## Publicarla
Es una web estática: sube esta carpeta tal cual a GitHub Pages, Netlify Drop (app.netlify.com/drop) o cualquier hosting con https.
Para probarla en el ordenador: `python3 -m http.server 8000` dentro de la carpeta y abre http://localhost:8000

## Sala para el público (tipo Kahoot)
El móvil que graba pulsa «Abrir sala»: sale un código de 6 cifras, un QR y un enlace. Los demás abren la web, ponen el código (o escanean el QR) y ven la grabación en directo con las cartas marcadas, el marcador y el historial, sin botones.
El vídeo va directo de móvil a móvil (WebRTC con PeerJS); el servidor público de PeerJS solo sirve para que se encuentren. Cada espectador es una subida de vídeo más para el móvil que graba: con más de 6-8 personas puede ir justo.

## Novedades
- **Cantes automáticos** (las 20 y las 40) y avisos de triunfo y de arrastre.
- **Sonidos arcade** y pantalla **GAME OVER** con el ganador.
- **HI SCORES**: historial de partidas y ranking de jugadores, guardado en el móvil.
- **Repetición** de la última baza (fotogramas + orden de las cartas).
- **Grada**: el público manda emojis y mensajes que salen en todos los móviles.
- **Sin cámara**: tocas las cartas en una rejilla y la app cuenta igual.
- **Modo laboratorio** (botón «Lab»): gris, histograma, normalización por percentil + gamma, Sobel, Canny, Otsu, componentes conexas y perspectiva (homografía) en directo.
