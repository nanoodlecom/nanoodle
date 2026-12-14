/* Use the game's original paintings directly. Paths are in source pixels.
   A silhouette keeps the black inside a hood, the shadow between ribs, and
   all the little chains that a black transparency key eats. No pixel reads,
   so a downloaded copy works from file: as well as on Pages. */
window.GrimPaint = function (surface) {
  "use strict";
  const outlines = {
    husk: `M241 81Q248 12 299 13Q354 13 358 73L392 52L376 80L432 76L481 121L528 124L462 142
      L500 182L533 247L571 241L564 287L587 310L568 367L527 411L538 368L561 322L532 314
      L505 385L465 387L503 352L508 306L477 287L444 296L428 334L423 282L470 258L483 249
      L458 206L413 162L397 195L410 291L441 333L473 451L489 548L469 588L498 640H417
      L427 579L401 490L378 445L386 403L352 372L337 524L306 415L290 496L263 418L235 481
      L239 514L300 578L270 608L205 639L195 613L244 581L213 553L202 593L183 475L247 365
      L275 299L247 245L220 338L209 203L178 257L145 291L190 308L211 359L178 335L138 334
      L119 364L146 411L184 411L154 435L100 403L99 376L82 404L135 457L90 454L52 400
      L67 309L111 296L138 229L170 178L108 175L171 143L184 112L213 110Z`,
    cultist: `M268 103Q288 22 331 19Q373 26 382 96L402 124L434 128L470 221L490 243L508 311
      L495 408L468 449L537 568L483 568L458 588L496 628L394 627L397 581L307 611L259 584
      L238 614L155 610L211 572L186 567L218 476L176 498L158 420L144 280L157 182L102 174
      L112 144L126 119L131 76L154 61L180 83L174 102L209 142L239 129Z`,
    wraith: `M278 71Q295 10 321 10Q344 12 367 73L444 113L555 124L625 169L631 231L591 256
      L604 203L570 245L548 200L537 309L514 385L514 302L493 228L469 338L464 267L428 232L448 323L492 390L459 442
      L476 525L531 578L478 623L280 638L63 619L45 550L141 501L69 521L96 438L189 394
      L150 379L239 253L179 316L158 362L130 368L182 240L141 279L133 342L126 254
      L93 308L78 371L72 324L102 251L100 209L52 272L11 243
      L21 171L102 129L158 133L232 95Z`,
    brute: `M105 149L137 152L122 94L168 104L156 74L187 41L206 79L233 77L246 24L268 54
      L298 38L320 53L317 26L350 51L405 68L399 32L445 42L460 81L511 43L512 110L543 127
      L565 203L587 214L594 189L632 275L610 409L569 462L496 457L452 367L491 309L476 271
      L455 268L422 295L454 355L471 435L496 475L483 535L530 595L514 625L389 621L405 535
      L374 504L363 459L334 431L297 431L276 457L305 509L285 557L300 589L145 610L132 570
      L206 527L155 481L176 385L228 336L209 284L194 329L146 372L149 441L102 465L23 439
      L8 388L77 275L89 229L103 254L135 227L108 205Z`,
    plague: `M253 94L273 54L311 42L351 54L397 61L474 25L471 61L546 47L550 89L524 121
      L564 125L536 174L561 246L527 411L515 394L507 340L488 371L461 435L486 522L455 504
      L459 548L426 529L456 607L393 633L349 618L360 550L321 510L275 582L147 603L218 552
      L162 544L147 373L118 231L142 181L178 137L208 129Z`,
    abbot: `M333 30L398 1L407 46L457 125L437 186L466 185L469 218L507 252L541 323L583 374
      L544 362L634 564L595 533L615 700L540 629L547 720L497 690L550 751L463 767L439 734
      L341 720L321 760L239 751L285 690L241 709L268 637L203 711L230 576L148 641L185 542
      L231 482L238 366L211 330L229 302L194 256L225 244L204 180L204 244L134 229L161 156
      L186 144L164 111L183 69L218 115L256 99L249 143L287 180L259 217L281 277L264 302
      L275 329L326 239L348 232L350 174L330 126L363 66Z`,
    vesper: `M139 24L188 53L199 25L214 97L256 132L290 179L325 165L267 118L302 44L281 7
      Q319 9 322 43L300 92L321 106L332 69L374 6L405 24L445 78L452 104L464 91L441 42
      Q450 7 491 6L467 36L512 113L454 151L475 191L517 149L558 101L576 32L585 63L628 18
      L599 99L565 158L591 334L568 352L563 482L539 440L545 569L515 559L573 678L648 714
      L502 754L439 741L339 765L220 749L52 722L177 665L255 536L224 565L199 416L183 333
      L191 179L159 94Z`,
    spire: `M254 101L285 5L339 51L313 134L344 215L369 192L423 225L381 312L381 348L431 339
      L394 377L444 394L420 440L394 427L406 489L465 525L485 583L458 613L296 626L190 594
      L195 552L258 493L270 436L227 450L195 390L230 342L247 345L210 279L193 240L246 217
      L278 243L285 151Z`,
    bell: `M124 18L185 101L201 91L236 103L228 53L269 83L321 60L323 39L382 55L356 77
      L403 101L413 74L443 91L438 108L485 137L453 156L464 225L479 303L416 321L417 251
      L402 284L441 339L428 394L451 423L439 444Q524 473 513 548Q469 619 321 619Q160 611
      124 548Q116 485 202 439L180 421L211 412L199 313L219 279L169 253L192 229L175 214
      L201 190L170 163L108 181L156 137Z M207 144L224 174L236 131Z M359 122L394 195L397
      146Z M304 287L357 289L372 268Z`,
    pyre: `M190 121L228 83L284 113L307 43L368 6L431 23L393 125L448 103L422 214L407 309
      L392 363L421 431L447 420L467 517L504 591Q331 670 137 587L161 527L181 440L217 443
      L236 362L221 225Z`,
    frost: `M312 11L343 59L360 80L376 216L406 227L414 359L444 442L478 388L507 478L498 525
      L518 589L419 632L213 632L131 592L152 520L131 433L169 395L188 434L220 405L213 277
      L243 285L249 163L275 129L277 72Z`,
    gallows: `M88 149L153 135L96 75L194 136L168 91L212 111L164 0L215 26L254 79L314 58L344 8
      L405 7L380 65L460 97L424 134L425 219L486 186L492 250L454 268L585 316L571 339L460 298
      L491 337L443 356L429 404L411 448L422 530L449 599Q306 649 161 600L191 517L172 371
      L138 363L144 272L71 299L107 236L146 227L145 167Z M174 273L174 341L189 365L255 349
      L234 318Z M256 155L275 122L310 103L308 134Z M368 110L370 195L392 222L389 120Z`,
    font: `M156 104L206 54L212 17L244 38L255 54L390 41L420 23L490 55L480 117L490 199
      L438 288L431 358L460 405L451 474Q542 553 396 622Q328 646 241 620Q122 555 193 475
      L186 399L216 351L204 280L156 192Z`
  };

  // Pivot, rotation from gait / attack / impulse, and outline of each
  // moving piece. Coordinates match the paintings above or the 512px knight.
  // The face stays on the torso so its gaze follows every flinch.
  const joints = {
    hero: [
      [191, 323, .29, .07, .52, "M157 302L230 327L200 424L223 512H123L127 466L155 422Z"],
      [318, 337, -.28, -.04, .38, "M284 330H355L339 427L390 512H283Z"],
      [142, 220, .09, .14, .40, "M0 183L126 208L176 234L150 382L137 445L100 475H0Z"],
      [229, 221, -.034, .25, -.16, "M138 186L188 181L258 221L310 234L358 213L462 204V367L381 341L262 319L236 282L155 230Z"],
    ],
    husk: [
      [194, 151, .22, .48, -.34, "M0 0H205L215 154L178 299L233 338L158 484H0Z"],
      [421, 124, -.26, -.51, .33, "M392 0H640V428L487 427L411 344L406 184Z"],
      [249, 371, .19, .09, -.14, "M146 459L242 340L290 428L316 640H148Z"],
      [404, 356, -.2, -.07, .16, "M365 419L386 344L423 366L533 640H376Z"],
    ],
    cultist: [
      [197, 149, .13, .7, .42, "M0 0H223L207 153L166 194L109 181H0Z"],
      [423, 225, -.08, -.25, .21, "M461 159L557 208L519 422L453 357L350 452L329 438L400 363Z"],
    ],
    wraith: [
      [251, 127, .16, .45, .37, "M0 0H205L269 113L233 199L61 409H0Z"],
      [398, 137, -.16, -.45, -.37, "M424 0H640V395L509 371L391 175Z"],
    ],
    brute: [
      [160, 239, .22, .31, -.20, "M0 194L133 222L219 270L131 479H0Z"],
      [509, 243, -.25, -.38, .18, "M506 185L640 190V471H481L437 341L470 295L442 243Z"],
    ],
    plague: [
      [434, 259, .18, -.50, .29, "M403 222L494 230L483 342L469 450L399 452L388 375L410 311Z"],
    ],
    abbot: [
      [253, 344, .078, -.24, .115, "M0 0H296L289 262L264 308L273 362L331 751L299 765L237 369L210 345H0Z"],
      [202, 122, -.24, .52, -.38, "M156 125L204 129L230 249H113Z"],
    ],
    vesper: [
      [266, 185, .045, -.32, .18, "M0 0H221L261 144L296 220L254 416L242 560L226 598L160 557H0Z"],
      [507, 185, -.045, .32, -.18, "M546 0H768V540L551 590L522 564L502 385L466 215L504 152Z"],
    ],
  };

  function flash(sprite, hero) {
    const tile = surface(sprite.width), g = tile.getContext("2d");
    g.drawImage(sprite, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = hero ? "#ffdb9f" : "#ffe8c3";
    g.fillRect(0, 0, tile.width, tile.height);
    return tile;
  }

  function rig(id, sprite, sourceSize) {
    const size = sprite.width, scale = size / sourceSize;
    const fixed = surface(size), base = fixed.getContext("2d");
    base.drawImage(sprite, 0, 0);
    base.scale(scale, scale);
    const pieces = [];
    // Cut from the outside in. Overlay a staff's bell on its pivot.
    for (const [x,y,walk,attack,hit,path] of joints[id].slice().reverse()) {
      const clip = new Path2D(path);
      const limb = surface(size), g = limb.getContext("2d");
      g.scale(scale, scale); g.clip(clip);
      g.drawImage(fixed, 0, 0, sourceSize, sourceSize);
      base.globalCompositeOperation = "destination-out";
      base.fill(clip);
      pieces.unshift({ limb, flash: flash(limb, id === "hero"), x:x/sourceSize, y:y/sourceSize, walk, attack, hit });
    }
    // Close the seam beneath a joint with deep cloth. Keep the lower
    // portion of the staff in front of the Abbot's robe as he raises it.
    const lining = {
      hero: "M146 213L184 181L315 229L339 307L302 357L161 334Z",
      husk: "M171 166L198 128L243 131L206 170Z M365 154L405 98L431 114L427 143Z",
      abbot: "M254 336L314 446L367 660L270 677L224 528Z",
      vesper: "M239 166L327 205L284 287L250 249Z M499 172L467 183L472 259L516 237Z",
      brute: "M130 212L178 179L205 263L144 286Z M460 213L511 173L545 256L488 273Z",
    };
    if (lining[id]) {
      base.globalCompositeOperation = "destination-over";
      base.fillStyle = "#140f0e"; base.fill(new Path2D(lining[id]));
    }
    if (id === "abbot") pieces[1].parent = pieces[0];
    if (id === "husk" || id === "hero") {
      const first = id === "husk" ? 2 : 0;
      pieces[first].foot = -1; pieces[first + 1].foot = 1;
    }
    sprite.rig = { fixed, flash: flash(fixed, id === "hero"), pieces };
  }

  function paint(id, art, src = art.naturalWidth) {
    const hero = id === "hero", boss = id === "abbot" || id === "vesper";
    const size = boss ? (id === "abbot" ? 218 : 264) : hero ? 128 : 122;
    // Thumbnail or original, keep masks and joints in native art coordinates.
    const pixels = Math.max(art.naturalWidth, size);
    const work = surface(pixels), g = work.getContext("2d");
    if (pixels !== src) g.scale(pixels / src, pixels / src);
    if (outlines[id]) g.clip(new Path2D(outlines[id]), "evenodd");
    // The floor is lit from the corners. Keep the warm edge on the steel
    // and let the orange rim already in the paintings catch that light.
    const light = hero ? 1.7 : id === "cultist" ? 1.66 : GRIM.ENEMIES[id] ? 1.49 : GRIM.TOWERS[id] ? 1.32 : 1;
    if (hero) { g.shadowColor = "#ffe0a7d1"; g.shadowBlur = 13 * pixels / src; }
    g.drawImage(art, 0, 0, src, src);
    // Add one exposure of the paint itself. WebKit doesn't implement the
    // canvas brightness filter on every device. This gives the same steel
    // highlights and dark recesses in all three browser engines.
    if (light > 1) {
      g.shadowColor = "transparent";
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = light - 1;
      g.drawImage(art, 0, 0, src, src);
    }
    // Halve the inked outlines in stages so chain links and mail don't
    // turn into isolated bright pixels when a limb rotates.
    let sprite = work;
    while (sprite.width > size) {
      const tile = surface(Math.max(size, sprite.width / 2));
      const c = tile.getContext("2d");
      c.imageSmoothingQuality = "high";
      c.drawImage(sprite, 0, 0, tile.width, tile.height);
      sprite = tile;
    }
    if (joints[id]) {
      sprite.flash = flash(sprite, hero);
      rig(id, sprite, src);
    }
    return sprite;
  }

  // Called in local coordinates with the origin on the body. No filters,
  // path clipping or readback while fighting. Rest and falls use one blit.
  function pose(ctx, img, size, left, o) {
    const body = img.rig;
    ctx.save();
    ctx.translate(left, -size / 2);
    const opacity = ctx.globalAlpha;
    function layer(tile, hit) {
      ctx.drawImage(tile, 0, 0, size, size);
      if (o.flash > 0) {
        ctx.globalAlpha = opacity * o.flash;
        ctx.drawImage(hit, 0, 0, size, size);
        ctx.globalAlpha = opacity;
      }
    }
    layer(body.fixed, body.flash);
    function pivot(p) {
      const x = p.x * size, y = p.y * size;
      const turn = p.walk * o.walk + p.attack * o.attack + p.hit * o.impulse;
      const lift = p.foot ? -Math.max(0, p.foot * o.lift) * size * .058 : 0;
      ctx.translate(x, y + lift); ctx.rotate(turn); ctx.translate(-x, -y);
    }
    for (const p of body.pieces) {
      ctx.save();
      if (p.parent) pivot(p.parent);
      pivot(p);
      layer(p.limb, p.flash);
      ctx.restore();
    }
    ctx.restore();
  }
  return { paint, pose };
};
