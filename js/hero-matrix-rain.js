(function () {
  var canvas = document.getElementById("hero-rain-canvas");
  if (!canvas) return;

  var ctx = canvas.getContext("2d");
  if (!ctx) return;

  var metrics = [
    "$60,927",
    "6.8x",
    "347",
    "876K",
    "$3.85",
    "ROAS",
    "CPL",
    "CTR",
    "$19,599",
    "957",
    "1,126",
    "329%",
    "$346",
    "SMB",
    "META",
    "SEO",
    "ADS",
    "$7.90",
    "173%",
    "4.2x",
    "512",
    "2.1M",
    "$128K",
    "CPA",
    "CPM",
    "CVR",
    "LTV",
    "MRR",
    "ARR",
    "$2.4M",
    "841",
    "2,400",
    "88%",
    "$1.2K",
    "B2B",
    "B2C",
    "D2C",
    "CRM",
    "CRO",
    "PPC",
    "SEM",
    "GTM",
    "KPI",
    "ROI",
    "ROAS",
    "META",
    "TIKTOK",
    "GOOGLE",
    "EMAIL",
    "LEADS",
    "PIPE",
    "SQL",
    "MQL",
    "$42",
    "9.4x",
    "61%",
    "$8.20",
    "210%",
    "$54K",
    "3.3x",
    "1,890",
    "74K",
    "$990",
    "5.6x",
    "412%",
    "$18K",
    "2.8x",
    "667",
    "44%",
    "$6.10",
    "128%",
    "$275",
    "OPS",
    "REV",
    "ACQ",
  ];
  var fontSize = 11;
  var colWidth = 8;
  var lineHeight = 9;
  var speed = 1.25;
  var frameMs = 40;
  var cols = 0;
  var drops = [];
  var drawTimer = null;

  function resize() {
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    cols = Math.floor(canvas.width / colWidth);
    var rowCount = Math.ceil(canvas.height / lineHeight) + 12;
    drops = Array(cols)
      .fill(0)
      .map(function () {
        return Math.random() * -rowCount;
      });
  }

  function draw() {
    if (!canvas.width || !canvas.height) return;

    ctx.fillStyle = "rgba(16,21,40,0.16)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = "600 " + fontSize + "px monospace";

    drops.forEach(function (y, i) {
      var word = metrics[Math.floor(Math.random() * metrics.length)];
      var r = Math.random();
      if (r > 0.7) ctx.fillStyle = "#d8e950";
      else if (r > 0.4) ctx.fillStyle = "#fe72e8";
      else ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.fillText(word, i * colWidth, y * lineHeight);
      if (y * lineHeight > canvas.height && Math.random() > 0.97) drops[i] = 0;
      drops[i] += speed;
    });
  }

  function start() {
    resize();
    if (drawTimer === null) {
      drawTimer = window.setInterval(draw, frameMs);
    }
  }

  window.addEventListener("resize", resize);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
