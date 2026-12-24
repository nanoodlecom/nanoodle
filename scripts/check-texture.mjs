// Offline checks for vendor/texture: file sizes, checksum, licence list, PyTorch match, wrap-around, repeatability,
// refused input, that large pictures keep their shape without repeating themselves every 128 px, that old choices still
// draw the same pixels, and two-way mixes, wear, codes, relatives and dragging.
// Runs the plain JavaScript path in Node, the worker too. A real Worker, the WebGL2 path and the pictures inside
// shelf.webp need a browser: check-texture-card.mjs covers those.
//   node scripts/check-texture.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "vendor", "texture");
const read = f => fs.readFileSync(path.join(DIR, f));
let failed = 0;
const ok = (pass, what) => { console.log(`${pass ? "ok  " : "FAIL"} ${what}`); if (!pass) failed++; };

// Same job rendered by the original PyTorch network with the shipped weights and this module's seeded noise: 32 x 32 RGB.
const PYTORCH = [
  { job: {"particle": 50, "seed": 1}, rgb: "inRcgmtXhmpThWdTiW9WjnVilpCImpeSpaGYnJiToJ+UmZaMoo91nI58j4BxmYp1oJB8oZN9oI51oo90ppB2qpR3qJV6molxj39oj3xmiXxvh3pvh3dngXJli3lijHddg1FBg1VBh1M/jVdCiVI8lVc/knVeopKIpZuMq5OGuKONooZssHFYqnhbrHljs3xlpGVLm2NIqnVenmFInmJHmmNMlmFMl2dRonZil2hTiltLkmZXlWtWi15KjVhEkFpGimpZhWJPglQ+g1A7hVA7kFxGjHlgoZmOp6COq5uKrKGMlYVkpWxXqX9eroBusYRvqXJUomlNlmJMoG1UpXBXn3BZn3VemXJfon5plXFbnXhkmnlmnH1mlXFem3JalnJee15QcE9Adkw4fUw3hFE5j11Gh3BSopiTpZ6XoJaCqKCQhHljml5PgVI5lGNOmmZSnV5AjU4xjVM9kV1FiVZAll9FkF1GlHBYjW5fiGhYjWpXhWBOh2VPe1pLcEo4a0w8aUtAZUU2b0s7cko5f1I9jVxFjHJPrp6QtKaUqZWFqaGXf3FZm2FQjFs+jFxJpXRdnGNGikwxjVI7jl1He1I+gVNAfU07e1dHdllLcFVHdllHZEIxZUQxYkAyYzwtXT0tfWBQcVNEellGd1FAgldCjV1Jl3ZUqZaFpZiKsZmGqqCRhHBZnV1FlmFEmmVQlmNLklk9jE81jVQ9lGJIiV9LimJRd0gyb0QvfFtKfGBOe19OdFNBbU05bkw6dE07bU49f2NUgWVUeV9PgWFQeFdDil1Jl3ZVppKEpZeNsJmFrqWTjHNbmV1DkFw9kl1FjFA3iUctik40mWJKlWNJjGBMkGlUjWNEfFI2hWZTgmlWfGNQc1dEbVI+dVhFc1A9cVVCdl1RfGFTgWRUhWRRh2lXkmhajW5Ppo+DpJWJopB/p6CQfXFfjltFj11BkFlCjVY7l11Cjlc+mmRLmW5XkGVThV5JjmpTi2xWfGVVe2hYempcfmtdc15MdV1NeFlJdltLiG5eh2VUglxIfVI/gVlIlGtamntZqpB9ppiLr5yFppyMeGlch1VFlmlPkV1Jkl1ElmFMom5WnmpUn3JbkGNNglI+hVhGflxOdltMcFZJd19Vel9Ub1BAc1JBe1REe11NkHFhhmNVfFZDgVA8g1VCj2JLmoFhpJF8q5yGtaSMs6mUhXVZjmJMnHhhm2tYiVc/k2ROoHRflGNPi11GlGZQj2NOiWBLf1pKe1xNfFtLfF1OgmVXfmFNgl9LflhChmhTjmhYhl9Nhl5Kl2lQk2dTmGtYooRosJqMo5aIsqKRt6+fmop2hVRCimJLmmxYjl5FkGFLk21ZjWVPgFVAiltKh2FOg2FOgmJQfmRVgWVUgmRVjHJklXtkhV9Mg1pHiGNQbEw6bE06ck06c0w5bUg0e1NFfnBdnZSNl5KRmZaOmZWQm5KEfFVBcVIvc0s1fFhEb047bVE2blJAaks5ZUc0Zkg3X0Y6Wkc4V0c5WUQ5XEU0ZlBGW0k8X0pAZktBZUczfmxmd2deemRZdWRgcGlig3VphYBrkIZ6lZKElZOBlJKDg4F6l4l2hHprgXRsh39ug31ydXFseHV0gnpvfnhtf3ZqfnVseW9kfHFmgHNofXBjfXBndW1jdmxkemljd29ipJyNoJiInpiHnJqImJaFoZ2So6KSo6KUoJ6Rnp6Qn52Snp6TrKSYrKOSpZ6OpZ+Mq6GMo5mJmI+BoJWFpZuJppmFpJmIopaDpJeEppuKpJqKo5mKopuMpJqNo5mLo5uLrqieqaWbqqSdqqWapqCZp6GcrKWaraefq6SeqKGaqKCWoZyWqqSap6SapqOeoJ6VqKGZtKuapaOaopuTpp+XpqCaqaSds6uhrKefrKefq6SarKWdraWasKidrqifrqmfpYFyoXlpoHRmonNnnnFiom5fqHFeqHNirXtssIV2tpKCr4+BuIp+qod1rI+BnYN9r5R/opuPqqqatKaVsaKKu6SJwaOIxaWLuKSOw6uVuKSPvZ2Iyp2GupqMrpaKqY2AnnFOonBOn25RpHFRo3JNp3FMqXFMpnBNonBQoHJRonRNmG1HpHFOn3BHo3pMlXtkoY1zmJOJn6KUpJ+Uo5yRtaSHspqDsZJ1tpqAupN1tI1prHZQsXJQpnVXn3ZTnXVRmWxMl2dMnGpSm21RmGtQnG5Qmm9SmG5SjGRNmXBXl3BUj2hNjGVQiWJIkmtLil9Go5B+mZSKm6CToqSUp6OUuqiPvJ+HuZF5r4Jjr3VZpWxMoWRFomJIn2hHkWVLlGtWn29QnGxUmmxWnW5XmmxWmGxWmW5YmW9VnXBVmWxVm29Vj2VNhl1Nhl5IkmVMm2hRpn5dmZOInJyPn5+QpqGPu6GLvJJ4t4JiqnNOpmlIpGtJpGxNnmhQn2xMoG5UnG5Zom5Snm5UlmlTmm1Xm2xUm2xTlGhUl2xWn25Vom5UnG5Vk2ZPk2VSlGZRoWxTn2VLmGlJmJGFmpqIq6CStaCKxZp7uXtgt3VSr25LpGlMoWtRomtRmmhOmmdQo2pSqWxQoHBUnW9TnW9VnXBVn3FSoXFRn3BSn29Som5SonBTnnBUmWtNoG9TpXRXo3BRlF5JeFJBgoB/kJKJraKUuqSMzplvtXFKsW1EsnBGomZIoGZQo21PpnBMo21OpW1Op29Sm3VYmHFYnXBWn3BVnXJWmXFYoHJWn25UpW5TpW9RnnBWl2tRoG9UmmlOmGpPiFhDe1hDkYyHk5KGqKKPtaiOyqB9tnNNtm5ItXFKq2tKqWhRq25Rq3FRpG5Sn25WoHJYoHJWmG5Wl2lRn3BWnXBWnXFXoHFWoXJXo3BVpHBToHBXnXFZnGxVlGZOjWFLlGRJnHBQmpOGmpmIqJ6OuaWUyJ+FtnFQuXBLtnNKsG9JtG5PsW5RsHBQqWxOq25SqW9UnmpLmm1Sl2xRoHNWnnFSoHBRoXFSpHNWpHVXpndWoG9Qnm9To3NYnnBVl2pQmmdPo21OmpKHlpiLsKGKuaGOvpl9unhYuW9FsnJNr25Ns21Lsm1Jq2tMp2lGqmlGqGpFoXBVpnpfqn1hpnpfqHpeqHpeo3RZonJYp3hdo3VXpXZYqHhcp3dbonNYoHFYnGhQqXJOkYl8k5aIs5yGu5p/xZh2uHhXtmpCt3BNrXBQsnBOrm1NpWxQnWlOo2xQqXFQpndbqntgrX1fp3dbn3BVpXZZpndalWhOpnZbpnZapHNWonBVnGxQl2dMnGtTpm9Wq3hUi5CFlJWIrpmDv5uAvo1ssXNNsGxCsWpIsnFQsHFRpWpMm2VNkmJLmWdNoG1SmmlPmWxUmWtOn3JVo3haonNWpHVWlmZIo3FUqHVZpXNToW1RoW1Qm2lMoW9VpmxUqnJam5qSl5qUspmEwpiBvYlvt3ZUsGlBsWZHsWpNsGtMq2pJp2lPo2pNp2xNn2dLkWRGgmBHj2tRl3JSl3VUm3ZVl3NQmmxKpW5MpnFOp3VPonBRpHFPnG5OonRVmWhEontloaGWnqCTpZmLuZaEt4lytXhUr2xFpWNDoVw6nVk7n1w9n14/nl0+nFg9mV08hWFBakYucEg0imhOgWNHfVo+h2NCiV1DmmJDm2E/oGdGnmZLmmZLl2VKjV5HkFs7rYp0qaicrK2VuKmCwJt8tJBvvYVYtntRt3xSrm9KqW9Qo21SpmpInl9Cl1hBnWVAo6CYoJqSpJmNpaGZpqScoZyWoJqUoJ2XpJ+SoJ2Top2Qo5+UoqGbop6WnZqUn52YpaCboKGeoKSepaWgoqKfpKWepqadqaWUp6aapqOYn52Yop6Wn5yTnJaOn5WGoZyUpZ+UrKOYs6iYs6iZsaiar6WXrqaZqKOaraedqqeeqaadqaWbrqicsKiZqKCVqKKVq6WYq6iYpqKQrqeYsKqarqmaraiarqiXrqiYrqWTraORqaCOpZyQqJ+Sq6KTpp+ToJeHn5eKoJqNpJ6So52TpZ6OqKCWraWXr6aZrKeZrqeYpqSXpqCWr6uco6SanKCUoaCTpaaco6aao6WaqKacq6eer6yhp6WYp6OWqqKTp6GQqqCPo5mKopqPqqORpp2K" },
  { job: {"blend": [50, 906, 0.4], "seed": 7}, rgb: "jEs8iUk5j008llBDlVFBhUM8kkY/kk8+jk49jUo8jEo7iUc5kE4/iEg5jk0/iks8jE09jE09kVFAhEM2i0o7kVFBjlBAkFFBkVJBiko5kU4+kk9AkVA/kVBAjkw8kU4+kFBBi0o8kE4+kks9lVFBiEVAkUU8k08/jEo7kE9AjEs8h0c5jEs9i0w9j1FCjk8/i0s7kVFCkFBBiEg5ikg5i0s8jE9AjVFCiU4+kFJCklFBkU4+jEk7i0o9kVJCjU4+kVJBjkw+j0s8kks9llJBkExAlEo+kEw8kU0+jkw9ikk6iko6i0k7jEw+iEk7i0w8j1FAkVBCiUo8i0w6jUw8jk4/jk9Bh0s9i09AiUs9kVBBjkw7j009j0w/kE9AjEw8klFBkU9AkVA/kk4+lFE/jEg/j0Y7klA/ikg5iEc3iUk5iko6i0k6h0c4i00+ik4+j1RCiEs7hUg5iEo7hkg4i007hUg4h0w7g0c4h0s8ik09kFA+lFNAk1FAj08/jk8+jEo7j00+klFBkk0/kVBAhEY/kEc9k1A/kU9AjEo7kE8+kFA/j04+jEs7jU0/iEo8g0Y3jk89iEo6jU0/kFA/h0g5gkU3g0k5iUw8jE9Aj1FBkFBAjEs7jUw8jU0+jE4+kE0/jUg7j0s8k05BlFFCik1JlUtBlE8/k1BCjEo8jEs7kE4+jUw8jEs6ikc4kE8/g0M1ikk7jEw8i0k6j00+h0Y5h0g6fT4zjUw+jUw9jEs9iUg6klFBjkw9i0k7kVBBj0w+kE09kVA/lVBAllNBl2Fml0xClE49k09Ak1FCj00+i0o8iEk6jlA+iUk6i0s6i0w7jE0+iUk6j1A9jUw8k1I/jU48kVJCkE8/j1A+jU49jUw+i0o8jU08jU49jUw9jkw9j04+jUo6mFJDllhGqYCDl0xEl089iUM1j0s9kU9AjEs9jE5Ah0k7kFFAj08+jU07jUw8i0o7kFA+lFJBlFNAk1RAiEk5kFA+k1NCkVA/j008hkQ2jU09jkw8k1BAj0w+ikk5jks7kUo+kVNHn3F9lEhGl1A8jEY2k04+k08/kU4+jk0+k1NDj04+jk08ikg4j009jEs7iko7kE4+jUw9i0s7iUk4klJAk1FBj008kk89j0w8j009kk4+kk4/jEw9iks7j049lU8/hUw8l3ZwkVBJkU06l1I/mFJAk1A9kE08klA/iUk5jE08i0o6i0s6hUY3jE09iEk6iUk6iks8iks8kVJCkFA/kU8/jk09lFJBk1A/lVJBkUw8k1FBikc5iEY6ikc7l1JCmWVZpX10nl1Rjkg4lEo5lEo7llA+kEs6j0s7iEQ0jUo5jko5jUo4kU49jkw8jEw7jkw8iUg5jUw8klFCi0s7i0o6ikk6kU0+kUw8kUs7lk8+j0o7koKFmI6MmZOTnZ2doaipp6+zqqqsmpKYlnyAjGlnh2BYhVlQglhPhFxRiFpNj1pHjFVBj1RBh049ilE/j1NBh0w6h006kVZCjllEiFlGhFxMhl9ThF9UhmNdi3Btk315u7q7vL67ur28u765ucG9vMO/vr+6vMG7u7u6t7awsa2tq6SnrqenqaSnqJ6dnJCSmYmMn4qIpoyEooB7pXt0oHpxnXpwon52nH95m4aDppmVraWgsq+rvLKtvbqxvbu0vMLAvcnCvci/tcK9s8G8t8O+tsS+t8XAusbAvMTAu8TCssHAuMW/ucrKucnOvMnJucTGvcPIwMfKzM7LxsrKx8zKxMbKvMbLx8zOxcvPyNHQxs7Nxc3Lw8rDxMrEwMjAuYNstH5otH1orXpkqXRfqHBcqXBdq3Vgr39ot4dytJd7uZd/wIZrwYltwYx5wpR/vaCLxK2ZybyrzMCzy8O5x8S8xMXEvcC4wbipz72j0LifzLKWxqqSwqGIv5qDwJJ5j0k6j0k5kU09iko6i0s8jUw9jEk6i0k7i0o7ikc3i0Y1i0c4j0k4k0o4kEk6kEo8jUg6jEc4jUc5kko4m1NDo1k/x7irt6+jmVE+lk47mE89kks7kkw7kEk3jkk5lE8/jEo8j0s9jUw9iks8iks+jE5AlFREjUw/h0Y5jEU5jUQ2iUY3ikc5jkg3jEc5jEY5ikY2ikU2hkMzj0o5kEw1lEQ0x7u1tLemi0AvkUo1kkc4jkg3ikc3i0U2ikQ3kk9AkEw6l1RCjEk4jks6jkw8ikk4jEo6i0k6iUY2i0U2jUY0jEc0ikc3i0c3i0c2ikY3iEU1iUM0iUEwjUEvjz8to0c4zsK2urCkj0Y0j0ozk0g3jEc1i0c1kEo5i0U0jEczikc2i0k4iUc2j089lVhGikw8i0w9h0g6jEs6jUo6i0c1ikY1h0Q2kU8+ikc2iEU2hEM1hkI2h0QzjUY1ij4vo09B08y6sqqckko3jkozkUY2jUc2ikQ0kEw7iUY0i0c0iUUzkU06kE06ikg2jks4lFJBjE0+iUc3jUo4jEU1kEYyjkY0jEU0jEYzk1A+jEo5kU89kEw9iEUxl1BAl047tWZV09G+tK6bnFQ/j0s0k0c2jEQxjUYzi0YzkEo3jEc0jEY0jUk3ikg3iUY0jUUxj0o4h0g4ikk5hkQ0ikQ1kEcyjUYzjEUzi0Uzjko7ikg4iUY1iUQ2h0c1nV5LmFpCr2dWys+9s7CemE86jkoykkc1jEQxi0QyiUQyikQyiUMxiUQzjEc1ikg3jUw7i0Uzjkg1jU08j1BAjU4+j0k7jkUyjUYzjEQzj0g0iUU1kEo7i0U1i0MyjUk1pGRUpGlZt3Nj0c68vK2dl048kEszk0g3jUg2kEk2kk46iEUzikU0j0w6jEc1kk49l1ZEj0s6kkw5jEg3i0k6iko8jUc6j0UzjEY0jUU1kEk1kkw6jkk5j0o5kUc4ikMyqGxgrYCBx5OM3NnJuqibm08+kU03kUc6kk4+jEYzikQyjEc3k1A+jEU1kUo4i0U0i0U0j0g1jEU0jUg3jUY2kk08jUM2kEUyj0Yzj0U2kkg3kkk5k0k5kEU0kEE0ikMwtHBivIJ90JeS19XKua6jm0w9kko2k0U4kko5kUU0jkMxjUU0k008kUs6jkY1jkc1j0g2jkU0j0Y2jEc2jkc3jUc2jkU2kEUzjkY0jEM0jkY1jkg3jUU1j0Y0jkIyh0Iwt3tvuJ2JzqOd1trMtrmlllNDi0gzjUMzi0U0jUQzjUUzjEU1jUg2ij8tjUAujUAvjEIxjEIxj0ExkEIxjkAxjEEwjT0wjT8vjT8xjTouk0Atj0AwkEAwjkEviT0xkFtPp4eSoqajqqmkxNfGvtG9kFRRhD8rhzYphj0piD4rhj4uhz0tiT4rgmhrf2RefV5Zel1bflpbf1VQfEpBgEpHglNTiFVahVlYg1xkhFdhi1dWillZkGltk3t9oI6PnZ+Yw7DGxLjCsKylw8u9tcfFs7S2pK6iqqSunZmWnJKUk42KjIWBh3dvv72xuLmpuLeqt7apuriptbWltbanubWosrKjsressrautraxtLeutbistbitu7yxtLqrv8C7u8G9zcnEyc3DxMvIxs7GwsjCx8nEwsa4yMi+w8W3wsS6v8O1wcK4vr+yraimp6SiqqemsKulsKups7SwsLStrquqrKmppqWoqaenr62ur62wpqWrpaaqoZ+dp52csKKhrqCZq6OhrqOisqumtqqjsqunsqumr6Kbq6WiraahopuaoZiTqqOdraakkU0/jElAj01AjEg/iVRPmGdokktDkks/kUtAkUo+hz84kklBi0dAjU1EkU1EkktBlUpAlEk+lEk/lE1EkkpDlE5Elk5Dk0tCkkxAkExBk0xBkUlAikc/i0k/kk1AlEpAkE06m1dDkVA+jUs5llE9nVFBm1BAl1E/kk48kUw6lk89mVI9lVA+lVJAmFNAllJBl1I+k087lVA/lVJAllJAllJBl1NAllM+l1FAlFBAlVA/kk48lVJAl1Q/mFNAlU89j008jEk7ikg5lVBBllBBg0A6lkk/k08/ikk6j0w9j009j0w8i0k7j00+i0o8kE9BkVFDj09BkU9AkU9AlFFDklBClFNDk1FClVFCkU0/j0o8lVBCk1BBk1BAkEw9k009" }
];

const T = await import("../vendor/texture/texture.mjs");
// Relative 0 of row 50 at seed 3.
const FIRST_CHILD = "EuD_7ATuBPrt-_H39eMTAu4M9fvxHvYc-R_8-iPl-PI";
const source = read("texture.mjs").toString(), text = read("texture-net.json"), file = JSON.parse(text), sources = JSON.parse(read("SOURCES.json"));

// ---- files
ok(fs.readdirSync(DIR).every(f => /^(texture\.mjs|recipe\.mjs|texture-net\.json|SOURCES\.json|README\.md|[\w-]+\.webp)$/.test(f)), "vendor/texture holds only the modules, the text weights, the licence list, the README and pictures (no .bin, checkpoint or stray copy)");
ok(text.length <= 900_000, `weights are ${text.length} bytes (limit 900000)`);
ok(!text.some(b => b > 126 || (b < 32 && b !== 10)), "weights are plain text");
ok(!/from\s*["']|import\s*\(|\brequire\s*\(|node:/.test(source.replace(/^\s*\/\/.*$/gm, "")), "the module imports nothing");
ok(/^ParticleGAN: 1024 of 20,000 .* unified_v21, for 200,000 steps in batches of 64\.$/.test(file.model), "the weights say what they are");

// The shelf pictures: one small WebP, 6 x 4 cells of 96 px. A lossy WebP keeps its size at bytes 26 to 29.
ok(T.shelfPicture === new URL("../vendor/texture/shelf.webp", import.meta.url).href, "shelfPicture is the address of shelf.webp");
const sprite = fs.existsSync(path.join(DIR, "shelf.webp")) ? read("shelf.webp") : Buffer.alloc(30);
ok(sprite.toString("latin1", 8, 16) === "WEBPVP8 " && sprite.readUInt16LE(26) === 576 && sprite.readUInt16LE(28) === 384, "shelf.webp is a 576 x 384 WebP");
ok(sprite.length <= 60_000, `shelf.webp is ${sprite.length} bytes (limit 60000)`);

// ---- checksum
const packed = Buffer.from(file.data, "base64");
const raw = Buffer.from(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
ok(raw.length === file.bytes && createHash("sha256").update(raw).digest("hex") === T.WEIGHTS_SHA256 && file.sha256 === T.WEIGHTS_SHA256, "checksum matches the module");
const broken = Buffer.from(packed); broken[broken.length >> 1] ^= 1;
ok(await T.decodeWeights({ ...file, data: broken.toString("base64") }).then(() => false, () => true), "damaged weights are refused");

// ---- licence list
const lists = Object.values(sources.sources), images = lists.flatMap(s => s.images);
ok(images.length === 3804 && images.length === sources.images, `licence list has ${images.length} images`);
ok(sources.licence === "CC0-1.0 only" && lists.every(s => s.licence === "CC0-1.0" && [s.licence_url, s.page, s.url].every(a => /^https:/.test(a)) && /\{id\}|\{file\}/.test(s.url)), "every source is CC0 with licence, page and download address");
ok(images.every(([id, hash]) => id && /^[0-9a-f]{16}$/.test(hash)) && new Set(images.map(i => i[0])).size === 3804, "every image has its own name and a hash");
ok(images.every(([, , family, made]) => family && ["scan", "procedural", "approximated", "blend"].includes(made)), "every image has a material family and how it was made");
ok(lists.filter(s => s.url.includes("{file}")).every(s => s.images.every(i => /^(train|test)-\d{5}-of-\d{5}:\d+$/.test(i[4]))), "every image from MatSynth says where it is");

// ---- pictures
const w = await T.decodeWeights(file);
const draw = (job, H, W = H) => { const g = T.generateJS(w, T.code(w, job), job.seed, H, W); let s; while (!(s = g.next()).done); return s.value; };
for (const { job, rgb } of PYTORCH) {
  const want = Buffer.from(rgb, "base64"), got = draw(job, 2); let worst = 0;
  for (let p = 0; p < 1024; p++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(got[p * 4 + c] - want[p * 3 + c]));
  ok(want.length === 3072 && worst <= 1, `${JSON.stringify(job)} matches PyTorch within 1 of 255 (worst ${worst})`);
}
const same = (a, b) => Buffer.compare(Buffer.from(a.buffer), Buffer.from(b.buffer)) === 0;
const job = { particle: 50, seed: 5 }, first = draw(job, 4);
ok(same(first, draw(job, 4)), "the same seed gives the same picture");
ok(!same(first, draw({ ...job, seed: 6 }, 4)), "another seed gives another picture");
ok(same(draw({ blend: [50, 906, 0], seed: 5 }, 4), first) && same(draw({ blend: [906, 50, 1], seed: 5 }, 4), first), "both ends of a blend are the plain materials");
ok(first.every((v, i) => i % 4 < 3 || v === 255), "pictures are opaque");

const long = v => Math.hypot(...v), row = i => long(T.code(w, { particle: i }));
ok([.25, .5, .75].every(t => Math.abs(long(T.code(w, { blend: [434, 110, t] })) - row(434) * (1 - t) - row(110) * t) < 1e-3), "blends keep the strength of their two materials");

// The step across the wrap-around edge should look like any other step. Averaged over materials, both directions, square and not.
function steps(d, H, W) {
  const h = H * 16, v = W * 16, at = (x, y, c) => d[(y * v + x) * 4 + c]; let edge = 0, inner = 0;
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < h; y++) { edge += Math.abs(at(0, y, c) - at(v - 1, y, c)) / h; for (let x = 1; x < v; x++) inner += Math.abs(at(x, y, c) - at(x - 1, y, c)) / h / (v - 1); }
    for (let x = 0; x < v; x++) { edge += Math.abs(at(x, 0, c) - at(x, h - 1, c)) / v; for (let y = 1; y < h; y++) inner += Math.abs(at(x, y, c) - at(x, y - 1, c)) / v / (h - 1); }
  }
  return [edge / 6, inner / 6];
}
const wraps = (list, what) => {
  const [edge, inner] = list.reduce((a, b) => [a[0] + b[0] / list.length, a[1] + b[1] / list.length], [0, 0]);
  ok(edge < inner * 1.35, `${what} wrap: edge step ${edge.toFixed(2)}, inside step ${inner.toFixed(2)}`);
};
wraps([[50, 6, 6], [961, 6, 6], [417, 6, 6], [476, 6, 6], [603, 5, 7], [300, 7, 5], [808, 6, 6], [172, 6, 6]].map(([particle, H, W]) => steps(draw({ particle, seed: 1 }, H, W), H, W)), "small pictures");

// Brightness compared with itself 128 px further. In irregular materials a high value means a visible repeat: without
// the drift in waves() these give about .04, .65 and .42. In a regular one a low value means a bent pattern: a drift of
// .35 pulls the weave apart and gives .11.
function repeat(d, S, X, Y) {
  const g = new Float64Array(S * S); let mean = 0, a = 0, b = 0;
  for (let i = 0; i < g.length; i++) mean += (g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]) / g.length;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = g[y * S + x] - mean; a += v * (g[(y + Y) % S * S + (x + X) % S] - mean); b += v * v; }
  return a / b;
}
const large = [[921, "concrete", 0, .3], [434, "light wood", 0, .5], [70, "rusty metal", 0, .35], [172, "woven wood", .4, 1]].map(([particle, name, low, high]) => {
  const d = draw({ particle, seed: 1 }, 24), v = Math.max(repeat(d, 384, 128, 0), repeat(d, 384, 0, 128));
  ok((!low || v >= low) && v < high, low ? `${name} at 384 px keeps its regular pattern (correlation ${v.toFixed(2)}, at least ${low})` : `${name} at 384 px does not plainly repeat every 128 px (correlation ${v.toFixed(2)}, limit ${high})`);
  return steps(d, 24, 24);
});
wraps(large, "large pictures");

// ---- large pictures
// PyTorch drew only 32 px, where nothing drifts. This is the 16 x 16 piece at (96, 96) of the blue tiles at 144 px,
// as this module drew it. A change to how large pictures are built moves it.
const CROP = "THimTHimTHilTHelTHekTHekTHekTHelTHilTHelS3elS3ekS3elS3emS3elS3elTHimTHilTHekTHimTHelTHekTHekTHelTHelTHelS3elS3imS3emS3emS3elS3elTHelTHilTHelTHekTHekTHelTHimTHelTHimS3elS3elS3ekS3inS3imS3inS3emTHemTHelTHekTHilTHekTHekTHelTHelTHejTHelTHimTHimTHelTHelS3elS3elTHekTHilTHelTHelTHekTHekTHejTHelTHekTHimTHelTHilTHelTHelTHelS3imTHimTHilTHilTHelTHelTHejTHelTHelTHelTHekTHimTHimTHimTHimTHelS3elTHemTHekTHekTHekTHelTHekTHejTHelTHelTHelTHimTHelTHelTHimS3elS3imTHelTHimTHekTHimTHelTHekTHekTHelTHekTHelTHelTHimTHelTHinS3elS3ekTHelTHekTHilTHilTHimTHekTHelTHekTHekTHelS3ekS3elS3elTHekS3ekS3imTHimTHimTHimTHekTHekTHelTHelTHekTHelTHekS3ajS3imS3imS3imS3ekS3ekTHelTHekTHelTHekTHelTHimTHekTHekTHekTHelS3ekS3elS3ekS3elS3ekS3ekS3elTHelTHelTHimTHelTHelTHimTHekTHelTHekS3ajS3elS3elS3ekS3elS3elS3akTHimTHelTHelTHelTHelTHilTHelTHelTHekS3ekS3elS3elS3imS3elS3elS3ekTHelTHekTHimTHekTHejTHilTHekTHelTHekTHelS3ekS3imS3elS3elS3ekTHekTHekTHelTHajTHemTHekTHimTHelTHekTHelTHejTHimTHekS3ekS3inS3elTHekTHelTHejTHelTHelTHelTHelTHilTHelTHelTHekTHelTHelTHekS3elS3im";
{
  const d = draw({ particle: 961, seed: 1 }, 9), want = Buffer.from(CROP, "base64"); let worst = 0;
  for (let i = 0; i < 256; i++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(d[((96 + (i >> 4)) * 144 + 96 + i % 16) * 4 + c] - want[i * 3 + c]));
  ok(want.length === 768 && worst <= 1, `blue tiles at 144 px are unchanged within 1 of 255 (worst ${worst})`);
}
// The drift field has to wrap too. The network smooths a jump there, so the wrap checks above cannot see one.
for (const [H, W] of [[24, 32], [40, 40]]) {
  const f = T.drift(T.seeded(1), H, W), at = (x, y) => f[y * W + x]; let across = 0, down = 0, inX = 0, inY = 0;
  for (let y = 0; y < H; y++) { across += Math.abs(at(0, y) - at(W - 1, y)) / H; for (let x = 1; x < W; x++) inX += Math.abs(at(x, y) - at(x - 1, y)) / H / (W - 1); }
  for (let x = 0; x < W; x++) { down += Math.abs(at(x, 0) - at(x, H - 1)) / W; for (let y = 1; y < H; y++) inY += Math.abs(at(x, y) - at(x, y - 1)) / W / (H - 1); }
  ok(across < inX * 1.5 && down < inY * 1.5, `the drift field wraps at ${W} x ${H} (edge ${across.toFixed(2)} and ${down.toFixed(2)}, inside ${inX.toFixed(2)} and ${inY.toFixed(2)})`);
}

// ---- refused input, before any worker is started
for (const [what, bad] of [["a row past the table", { particle: 5000 }], ["a row below it", { particle: -1 }], ["no row", {}], ["a size off the 16 px steps", { particle: 1, size: 500 }],
  ["a size over the limit", { particle: 1, size: 1040 }], ["a blend without its amount", { blend: [1, 2, 3] }], ["a blend of a row that is not there", { blend: [1, 1024, .5] }], ["half a seed", { particle: 1, seed: 1.5 }]])
  await assert.rejects(T.render(bad), RangeError).then(() => ok(true, `render() refuses ${what}`), () => ok(false, `render() refuses ${what}`));

// ---- codes, two-way mixes, wear and relatives, through the page functions and the real worker, both in this process
// The worker is a second copy of the module; messages go through timers, in order, as between a page and its worker.
const posted = [], finished = [];
{
  globalThis.onmessage = null;   // a worker has this name; a module cannot make it up
  globalThis.WorkerGlobalScope = class { static [Symbol.hasInstance]() { return true; } };
  Object.defineProperty(globalThis, "self", { value: { name: "nanoodle-texture" }, configurable: true, writable: true });
  await import("../vendor/texture/texture.mjs?worker");
  delete globalThis.WorkerGlobalScope;
  const inbox = globalThis.onmessage; let page;
  globalThis.Worker = class { constructor() { page = this; } postMessage(m) { posted.push(m); setTimeout(inbox, 0, { data: structuredClone(m) }); } terminate() {} };
  globalThis.postMessage = m => { if (m.pixels) finished.push(m.id); setTimeout(() => page.onmessage({ data: m }), 0); };
  globalThis.fetch = async () => ({ ok: true, json: async () => file });
  globalThis.ImageData = class { constructor(data) { this.data = data; } };
  globalThis.document = { createElement: () => { const c = { getContext: () => ({ putImageData: d => c.data = d.data }) }; return c; } };
}
const pixels = async o => (await T.render(o)).data;
const hash = d => createHash("sha256").update(d).digest("hex");
const apart = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / (a.length * .75);

// Old recipes are sacred: these are the pictures of the module before mixes and wear, to the pixel.
const BEFORE = [[{ particle: 50, seed: 5, size: 64 }, "b8da77a23a6d16cdf40cdcc88808917768564873336da4cf1afa47db8dd96054"],
  [{ blend: [50, 906, .4], seed: 7, size: 144 }, "eff60d002f882023d480b889d4a77c570a8fb5d0e1a033930507aecf4158899d"],
  [{ particle: 961, seed: 1, size: 144 }, "b5e1a1728d8633f8457f77b268d479cae525ede97bac0572fc76e2e09d946640"]];
for (const [o, want] of BEFORE) ok(hash(await pixels(o)) === want, `${JSON.stringify(o)} is drawn as before, to the pixel`);
const blended = { seed: 7, size: 144 }, ends = { a: 50, b: 906 };
ok(hash(await pixels({ mix: { ...ends, pattern: .4, surface: .4 }, ...blended })) === BEFORE[1][1], "a mix with equal pattern and surface is the blend, to the pixel");
ok(hash(await pixels({ mix: { a: 50 }, seed: 5, size: 64 })) === BEFORE[0][1] && hash(await pixels({ mix: { a: 50, b: -1 }, seed: 5, size: 64 })) === BEFORE[0][1], "a mix with no second end is the material");
ok(hash(await pixels({ mix: { a: 50 }, wear: 1, seed: 5, size: 64 })) === BEFORE[0][1] && hash(await pixels({ particle: 961, wear: 1, seed: 1, size: 144 })) === BEFORE[2][1], "wear 1 is no wear, to the pixel");
{
  const at = (pattern, surface) => pixels({ mix: { ...ends, pattern, surface }, ...blended }), low = await at(0, 0), high = await at(1, 1), shape = await at(1, 0), skin = await at(0, 1);
  ok([shape, skin].every(d => apart(d, low) > 4 && apart(d, high) > 4) && apart(shape, skin) > 4, "pattern and surface move separately");
  const worn = await Promise.all([0, 1, 3].map(wear => pixels({ mix: { a: 50 }, wear, seed: 5, size: 64 })));
  ok(apart(worn[0], worn[1]) > 1 && apart(worn[1], worn[2]) > 3, `wear changes the picture (0 is ${apart(worn[0], worn[1]).toFixed(1)} from 1, 3 is ${apart(worn[2], worn[1]).toFixed(1)})`);
}

// A code made from a row. relatives() at amount 0 gives the code of its parent.
const codeOf = async end => (await T.relatives(end, { amount: 0, count: 1 }))[0];
for (const row of [50, 417, 961]) {
  const c = await codeOf(row), d = apart(await pixels({ mix: { a: c }, seed: 1, size: 144 }), await pixels({ particle: row, seed: 1, size: 144 }));
  ok(/^[\w-]{43}$/.test(c) && T.isEnd(c) && d < 1.5, `the code of row ${row} draws a near identical picture (mean difference ${d.toFixed(2)} of 255)`);
  ok(await codeOf(c) === c, `the code of row ${row} stays itself`);
}
{
  const one = await T.relatives(50, { seed: 3 }), again = await T.relatives(50, { seed: 3 }), other = await T.relatives(50, { seed: 4 });
  ok(one.length === 8 && one.every(T.isEnd) && JSON.stringify(one) === JSON.stringify(again), "relatives are the same on every call");
  ok(new Set([...one, ...other, await codeOf(50)]).size === 17, "relatives all differ, from each other, from the parent and between seeds");
  // Written down, so that no device or later change breeds other relatives from the same choice.
  ok(one[0] === FIRST_CHILD, `relative 0 of row 50 at seed 3 is ${one[0]}`);
  const parent = long(T.code(w, { particle: 50 })), lengths = one.map(c => long(T.code(w, { particle: c })));
  ok(lengths.every(l => Math.abs(l - parent) < parent * .02), "relatives keep the strength of their parent");
  const next = await T.relatives(one[0], { seed: 3, amount: .2, count: 3 });
  ok(next.length === 3 && next.every(c => T.isEnd(c) && c.length === 43), "a relative can be a parent, and its relatives are no longer");
  const picture = await pixels({ mix: { a: one[0], b: one[1], pattern: .2, surface: .9 }, wear: 2, seed: 2, size: 64 });
  ok(picture.length === 64 * 64 * 4, "codes mix like rows do");
}

// ---- a mix fused into one end keeps its pattern and its surface
{
  const mix = { ...ends, pattern: 1, surface: .2 }, two = await T.fuse(mix), whole = await pixels({ mix, ...blended }), d = apart(await pixels({ mix: { a: two }, ...blended }), whole);
  ok(two.length === 86 && T.isEnd(two) && d < 1.5, `a fused mix draws as the mix did (mean difference ${d.toFixed(2)} of 255)`);
  ok(apart(await pixels({ mix: { a: two, b: 300, pattern: 0, surface: 0 }, ...blended }), whole) === apart(await pixels({ mix: { a: two }, ...blended }), whole), "and is the same as one end of a blend at 0");
  const children = await T.relatives(two, { seed: 2 });
  ok(children.every(c => T.isEnd(c) && c.length === 86) && new Set(children).size === 8, "its relatives are two codes too, and no longer");
  ok(await T.fuse({ ...ends, pattern: 0, surface: 0 }) === 50 && await T.fuse({ ...ends, pattern: 1, surface: 1 }) === 906 && await T.fuse({ a: two }) === two, "with nothing to mix the end itself comes back");
  ok((await T.fuse({ ...ends, pattern: .5, surface: .5 })).length === 43, "equal amounts make a short code");
}

// ---- bad ends
const good = "A".repeat(43);
ok(T.isEnd(good + good) && !T.isEnd(good + "A".repeat(42) + "B") && !T.isEnd(good.repeat(3)), "isEnd() takes two codes written as one, checked like one");
ok(T.isEnd(0) && T.isEnd(1023) && T.isEnd(good), "isEnd() takes rows and codes");
const BAD = [-1, 1024, 1.5, NaN, null, undefined, true, "50", "", "A".repeat(42), "A".repeat(44), "A".repeat(42) + "B", "A".repeat(42) + "=", "+" + "A".repeat(42), "A".repeat(42) + "A\n", [good], { length: 43 }];
ok(BAD.every(v => !T.isEnd(v)), "isEnd() refuses everything else");
const refused = p => p.then(() => false, e => e instanceof RangeError);
for (const [what, bad] of [["a bad first end", { mix: { a: "x" } }], ["a bad second end", { mix: { a: 1, b: 1024, pattern: 0, surface: 0 } }], ["-1 as the first end", { mix: { a: -1 } }],
  ["a second end without amounts", { mix: { a: 1, b: 2 } }], ["an amount over 1", { mix: { a: 1, b: 2, pattern: 1.1, surface: 0 } }], ["an amount that is text", { mix: { a: 1, b: 2, pattern: .5, surface: "0.5" } }],
  ["wear over 3", { mix: { a: 1 }, wear: 3.1 }], ["wear below 0", { particle: 1, wear: -.1 }], ["wear that is text", { particle: 1, wear: "1" }], ["a code where a row is asked for", { particle: good }]])
  ok(await refused(T.render({ size: 32, ...bad })), `render() refuses ${what}`);
ok((await Promise.all([[1024], [-1], ["x"], [1, { seed: 1.5 }], [1, { count: 0 }], [1, { count: 65 }], [1, { amount: -1 }], [1, { amount: NaN }]].map(a => refused(T.relatives(...a))))).every(Boolean), "relatives() refuses bad ends and settings");

// ---- dragging: only the newest request matters
const outcome = p => p.then(() => "drawn", e => e.name);
const live = (row, signal) => outcome(T.render({ particle: row, size: 32, live: true, signal }));
const sentFrom = n => posted.slice(n).filter(m => "size" in m).map(m => m.particle);
const until = async what => { for (let i = 0; !what(); i++) { if (i > 2000) throw new Error("waited too long"); await new Promise(r => setTimeout(r, 1)); } };
{
  let n = posted.length;
  const burst = await Promise.all(Array.from({ length: 20 }, (_, i) => live(i)));
  ok(burst.every((r, i) => r === (i < 19 ? "AbortError" : "drawn")) && JSON.stringify(sentFrom(n)) === "[19]", "of many quick requests only the newest is drawn");
  n = posted.length;
  const first = live(100); await until(() => posted.length > n);
  const rest = await Promise.all([101, 102, 103, 104].map(i => live(i)));
  ok(await first === "drawn" && rest.join() === "AbortError,AbortError,AbortError,drawn" && JSON.stringify(sentFrom(n)) === "[100,104]", "one already on its way is finished, then only the newest follows");
  n = posted.length;
  const cards = [200, 201, 202].map(i => T.render({ particle: i, size: 64 }));
  await until(() => posted.length >= n + 3);
  const before = finished.length, hand = live(203);
  await Promise.all([...cards, hand]);
  const order = finished.slice(before), mine = posted.slice(n).find(m => m.particle === 203).id;
  ok(order.indexOf(mine) >= 0 && order.indexOf(mine) < order.length - 1, "a dragged picture does not wait behind the other pictures");
  const stop = new AbortController(), halted = live(300, stop.signal), stop2 = new AbortController(); stop.abort();
  ok(await halted === "AbortError" && await live(301) === "drawn", "a stopped one leaves the way clear");
  n = posted.length;
  const going = live(302, stop2.signal); await until(() => posted.length > n); stop2.abort();
  ok(await going === "AbortError" && await live(303) === "drawn", "so does one stopped while it is drawn");
  const left = [live(304), live(305)]; await until(() => finished.length); T.dispose();
  ok((await Promise.all(left)).every(r => r === "AbortError" || r === "drawn") && await live(306) === "drawn", "after dispose() dragging works again");
  T.dispose();
}

// ---- shelf
ok(T.shelf.length === 24 && new Set(T.shelf.map(s => s.particle)).size === 24 && T.shelf.every(s => s.name && s.particle >= 0 && s.particle < T.PARTICLES), "24 different named materials on the shelf");
let r = 0; const picks = Array.from({ length: 1024 }, () => T.anotherParticle(() => (r++ % 1024) / 1024));
ok(picks.every(i => i >= 0 && i < 1024) && new Set(picks).size === 1024, "another material can be any of the 1,024 rows");

console.log(failed ? `\n${failed} texture check(s) failed` : "\nAll texture checks passed");
process.exitCode = failed ? 1 : 0;
