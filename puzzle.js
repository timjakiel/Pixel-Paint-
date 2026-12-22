// Things the rest of the app asks of any picture, whichever style it is.
//   pixels: { n, palette, cells }                 paints one square at a time
//   shapes: { type: 'shapes', n, palette, cells } paints one patch at a time
// cells holds a palette position for every spot on the n x n grid.
const Puzzle = (() => {
  const isShapes = (p) => p.type === 'shapes';
  const itemColors = (p) => (isShapes(p) ? Shapes.patches(p.cells).color : p.cells);

  // A small picture, grey where it isn't painted. Leave filled out for all painted.
  function thumbnail(canvas, puzzle, filled) {
    const { n, palette, cells } = puzzle;
    canvas.width = canvas.height = n;
    const g = canvas.getContext('2d');
    const img = g.createImageData(n, n);
    const id = filled && isShapes(puzzle) && filled.some(Boolean) ? Shapes.patches(cells).id : null;
    const greys = palette.map((p) => { const v = Converter.grey(p.rgb); return [v, v, v]; });
    cells.forEach((c, i) => {
      const on = !filled || filled[id ? id[i] : i];
      img.data.set(on ? palette[c].rgb : greys[c], i * 4);
      img.data[i * 4 + 3] = 255;
    });
    g.putImageData(img, 0, 0);
  }

  // The finished art, about as big as asked.
  function finished(canvas, puzzle, side) {
    if (isShapes(puzzle)) { Shapes.drawFinished(canvas, puzzle, side); return; }
    const small = document.createElement('canvas');
    thumbnail(small, puzzle);
    canvas.width = canvas.height = puzzle.n * Math.max(1, Math.floor(side / puzzle.n));
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(small, 0, 0, canvas.width, canvas.height);
  }

  return { isShapes, itemColors, thumbnail, finished };
})();
