// Cancels file drags so the browser never opens a dropped file. Nothing is read.
for (const type of ["dragover", "drop"]) {
  window.addEventListener(type, (event) => event.preventDefault());
}
