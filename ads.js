// The "ad": a home video that earns extra hints. It arrives in a gift file and
// is kept on the phone, never in the app's own files or online.
const Ads = (() => {
  const $ = (id) => document.getElementById(id);
  const view = $('adVideo');
  let ids = [];
  let last = null; // so two videos take turns
  let url = null;
  let paid = false;

  const load = async () => { try { ids = await Store.videoIds(); } catch { /* keep the last known list */ } };

  function clear() {
    view.pause();
    view.removeAttribute('src');
    view.load();
    if (url) URL.revokeObjectURL(url);
    url = null;
  }

  // Gets the video ready while the question is showing, because iPhones only
  // play sound when the video starts straight from a tap.
  async function prepare() {
    clear();
    $('watchAd').disabled = true;
    const others = ids.filter((id) => id !== last);
    const id = (others.length ? others : ids)[Math.floor(Math.random() * (others.length || ids.length))];
    try {
      const { type, bytes } = await Store.video(id);
      if (!$('adBox').open) return;
      last = id;
      url = URL.createObjectURL(new Blob([bytes], { type }));
      view.src = url;
      view.load();
      $('watchAd').disabled = false;
    } catch {
      $('adText').textContent = "The ad won't load. Close the app fully, then open it again.";
    }
  }

  // Returns false when there is no video on this phone.
  function offer() {
    if (!ids.length) return false;
    $('adText').textContent = `Watch a quick ad to get ${Store.HINTS.ad} more, or finish a picture to earn ${Store.HINTS.each}.`;
    $('adBox').showModal();
    prepare();
    return true;
  }

  function countDown() {
    const left = Math.ceil(view.duration - view.currentTime);
    $('adLeft').textContent = Number.isFinite(left) ? `Ad. ${Store.HINTS.ad} hints in ${Math.max(0, left)}s` : 'Ad';
  }

  function play() {
    $('adPlay').hidden = true;
    view.play().catch(() => { if ($('adView').open && !view.ended) $('adPlay').hidden = false; });
  }

  $('watchAd').addEventListener('click', () => {
    paid = false;
    $('adDone').hidden = true;
    $('adLeft').hidden = $('adSkip').hidden = false;
    countDown();
    Music.hold(true);
    $('adView').showModal();
    $('adBox').close();
    play();
  });
  $('adPlay').addEventListener('click', play);
  view.addEventListener('timeupdate', countDown);
  // A phone call or leaving the app pauses it. She picks up where it stopped.
  view.addEventListener('pause', () => { if ($('adView').open && !view.ended) $('adPlay').hidden = false; });
  view.addEventListener('ended', async () => {
    if (paid || !$('adView').open) return;
    paid = true;
    const added = await Hints.add(Store.HINTS.ad);
    $('adEarned').textContent = added ? `You earned ${added} ${added === 1 ? 'hint' : 'hints'}!` : "Those hints didn't save. Try again.";
    $('adLeft').hidden = $('adSkip').hidden = $('adPlay').hidden = true;
    $('adDone').hidden = false;
  });
  $('adBox').addEventListener('close', () => { if (!$('adView').open) clear(); });
  $('adView').addEventListener('close', () => { clear(); Music.hold(false); });

  load();
  return { offer, load };
})();
