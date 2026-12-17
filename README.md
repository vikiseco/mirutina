# Mi rutina

App web para registrar la rutina del gimnasio. Se instala en el iPhone desde Safari
(Compartir → Agregar a inicio), funciona sin conexión y guarda los datos solo en el teléfono.

- Sin build: HTML, CSS y JavaScript (módulos ES).
- `seed.js`: ejercicios y lista fija de músculos.
- `logic.js`: "la última vez", récords y armado de sesiones.
- `db.js`: almacenamiento local (IndexedDB).
- `sw.js`: modo sin conexión. Al publicar cambios, subí el número de `CACHE`.

Para probar en la compu: `python3 -m http.server` y abrir http://localhost:8000.

Fotos de los ejercicios: [free-exercise-db](https://github.com/yuhonas/free-exercise-db), de dominio público (Unlicense).
