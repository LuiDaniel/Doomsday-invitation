/* ============================================================
   CONFIGURACIÓN DE LA INVITACIÓN — edita solo este archivo
   ------------------------------------------------------------
   El nombre también se puede poner en el link:
     https://tu-sitio.netlify.app/?n=Mariela   (cambia el nombre en cada link)
   Para probar una escena directo:  ?escena=3  (0 a 5)
   ============================================================ */
window.CONFIG = {
  // ---------- PÁGINA INICIAL (la trampa: "Tengo algo para ti") ----------
  paginaCursi: true,                              // false = empieza directo en la transmisión de Doom
  musicaRomantica: 'assets/audio/cancion-romantica.m4a', // tu canción (respaldo: 'assets/audio/caja-musical.m4a')
  volumenRomantica: 0.35,                         // más baja que la música de Doom, que debe predominar
  // frases que se escriben al tocar; la ÚLTIMA se corta a la mitad cuando Doom intercepta ({n} = nombre)
  frasesCursis: [
    '¿Te gustaría salir conmigo...',
  ],

  // Logo plano del inicio (p. ej. 'assets/img/logo-doomsday.jpg'). '' = emblema metálico 3D con humo.
  logoInicio: '',
  // Logo de Latveria para el emblema 3D: ruta a un PNG con fondo transparente
  // (ej. 'assets/img/latveria.png'). Se convierte solo en metal 3D con relieve y luz.
  // '' = escudo del medallón de Doom.
  logoLatveria: '',

  // Puntos de la máscara de Doom en assets/img/doom.jpg (% del ancho / alto de la imagen)
  doomCara: {
    cabeza: { x: 45.8, y: 44.3 },
    ojoIzq: { x: 43.2, y: 38.0 },
    ojoDer: { x: 48.2, y: 38.0 },
    boca: { x: 46.0, y: 50.6 },
  },

  // ---------- AUDIO (poner '' en cualquiera para silenciarlo) ----------
  radio: 'assets/audio/radio.m4a',                // radio entrecortada del inicio
  musicaEntrada: 'assets/audio/entrada-doom.m4a', // música de la caída (golpe en el aterrizaje)
  entradaInicio: 0.15,                            // seg. de adelanto: el golpe fuerte cae en el aterrizaje
  musica: 'assets/audio/musica-lana.m4a',         // Lana Del Rey (versión extendida): desde que Doom cae hasta el contador final (bucle)
  volumenMusicaInicio: 0.3,                       // volumen suave durante la caída y el video de Doom volteando
  volumenMusica: 0.85,                            // volumen pleno desde que termina ese video (0 a 1)
  volumenMusicaVoz: 0.55,                         // mientras Doom dice "He venido a recolectarte" (antes 0.12)
  musicaBoleto: '',                               // '' = Lana Del Rey sigue en el boleto y el contador
  volumenBoleto: 0.85,
  audioCiclope: 'assets/audio/ciclope-corto.m4a', // versión 2 s más corta (original: 'assets/audio/ciclope.m4a')
  ciclopeSaltar: 0.4,                             // seg. que se salta al inicio del video y audio de Cíclope
  sonidoMjolnir: 'assets/audio/mjolnir2.m4a',     // electricidad, 2 truenos que se acercan, trueno + vidrio en el impacto (1.35 s)
  audioContador: 'assets/audio/contador.m4a',     // sonido original del contador, en bucle continuo
  volumenContador: 0.45,                          // se suma por debajo de la música del boleto
  sonidoVideos: false,                            // audio original de los clips de Doom (apagado)
  efectos: false,                                 // efectos de sonido sintéticos (apagados)

  // Imagen de Doom que aparece después del video "doom volteando" (mientras habla).
  // Si no existe, se usa el último cuadro del video.
  imagenDoom: 'assets/img/doom.jpg',

  nombre: '',                   // vacío: el nombre va en el link (?n=Mariela). Sin nombre dice "Tú"
  deParte: '',                  // quién la invita (o usa ?de= en el link)

  pelicula: 'AVENGERS: DOOMSDAY',
  fecha: '2026-12-18T19:30:00', // AAAA-MM-DDTHH:MM:SS (hora local)
  cine: 'Por confirmar',
  sala: '—',
  asiento: '—',

  // WhatsApp de quien invita, con código de país y sin "+" (ej: '59171234567').
  // Si se deja vacío, WhatsApp dejará elegir el contacto.
  whatsapp: '',
  mensajeWhatsapp: 'Acepto ser tu invitada de honor 💚 Nos vemos en el cine para Avengers: Doomsday.',

  // Diálogo de Doom (usa {n} para el nombre)
  dialogo: [
    '{n}...',
    'He cruzado mil realidades para encontrarte.',
    'He venido por <b>ti</b>.',     // el audio sigue diciendo "He venido a recolectarte"; solo cambia el subtítulo
  ],
  // Pregunta final: texto + logo de la película + texto
  pregunta: '¿QUIERES IR A VER',
  preguntaLogo: 'assets/img/logo-pregunta.png', // logo con bordes difuminados ('' = sin logo)
  preguntaFin: 'CONMIGO?',

  // Tiempos de los videos (segundos). null = al final del video
  caidaImpacto: 1.85,            // segundo exacto en que Doom toca el suelo
  // Energía verde en la mano de Doom (% del cuadro de la imagen de Doom). null = desactivado
  mano: null,
  // Ojos de Cíclope en el último cuadro de ciclope.mp4 (% del cuadro del video)
  ojosCiclopeVideo: { x: 49, y: 28 },
  // Ojos de Cíclope si se usa imagen holográfica (% dentro de su imagen)
  ojosCiclope: { x: 50, y: 29 },

  // Voz real de Doom: suena en la línea número 'vozLinea' del diálogo (0 = la primera)
  vozDoom: 'assets/audio/voz-recolectarte.m4a', // voz más fuerte y presente
  volumenVoz: 1.15,                              // refuerzo extra (1 = normal; más de 1.2 puede distorsionar)
  vozLinea: 2,                  // "He venido por ti." (con la voz de "He venido a recolectarte")
};
