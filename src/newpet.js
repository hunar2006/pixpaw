const $ = (id) => document.getElementById(id);
let photo = null;

const show = (id) => document.querySelectorAll('.step').forEach((s) => s.classList.toggle('on', s.id === id));

newpet.estimates().then((e) => {
  if (e.backend === 'local') {
    $('q-high').textContent = 'your GPU, unlimited';
    $('q-standard').textContent = 'your GPU, faster';
    document.querySelector('.quality + .hint').textContent =
      'High: bigger and more detailed frames, every animation drawn twice and the best kept.';
    return;
  }
  for (const q of ['high', 'standard']) {
    const per = 10000 / e[q].neurons;
    const label = per < 2 ? 'about 1 to 2 pets a day' : `about ${Math.floor(per)} pets a day`;
    $(`q-${q}`).textContent = label;
  }
});

$('pick').onclick = async () => {
  const r = await newpet.pickPhoto();
  if (!r) return;
  photo = r.path;
  $('thumb').src = r.thumb;
  $('thumb').style.display = 'block';
  $('pick').textContent = 'Change photo…';
  if (!$('name').value) $('name').value = r.name;
  $('go').disabled = false;
};

$('cancel').onclick = () => window.close();
$('close').onclick = () => window.close();

$('go').onclick = () => {
  show('s-work');
  newpet.start({
    photo,
    species: $('species').value,
    details: $('details').value,
    name: $('name').value.trim() || 'My pet',
    quality: document.querySelector('input[name=q]:checked').value,
  });
};

newpet.on('progress', ({ done, total, label }) => {
  show('s-work');
  $('work-label').textContent = label;
  $('bar').style.width = `${Math.round((done / total) * 100)}%`;
});

newpet.on('pick', ({ images, round }) => {
  const box = $('cands');
  box.innerHTML = '';
  images.forEach((src, i) => {
    const b = document.createElement('button');
    const img = document.createElement('img');
    img.src = src;
    b.appendChild(img);
    b.onclick = () => {
      show('s-work');
      $('work-label').textContent = 'great pick! drawing the animations…';
      newpet.picked(i);
    };
    box.appendChild(b);
  });
  $('reroll').style.display = round >= 1 ? 'none' : '';
  show('s-pick');
});
$('reroll').onclick = () => {
  show('s-work');
  $('work-label').textContent = 'drawing new ideas…';
  newpet.picked(-1);
};

newpet.on('done', () => show('s-done'));
newpet.on('error', (msg) => {
  $('done-title').textContent = 'That didn’t work';
  $('done-text').className = 'err';
  $('done-text').textContent = msg;
  show('s-done');
});
