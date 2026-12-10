// A sticky note the pet pinned to the desktop. Drag it anywhere; x removes it.
const params = new URLSearchParams(location.search);
document.getElementById('text').textContent = params.get('text') || '';
document.body.className = params.get('color') || 'yellow';
// a slight random tilt, like a real note
document.getElementById('note').style.rotate = `${(Math.random() * 4 - 2).toFixed(1)}deg`;
document.getElementById('x').onclick = () => sticky.close(params.get('id'));
