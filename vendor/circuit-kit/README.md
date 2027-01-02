# nanoodle-circuit-kit

> In the repository of the website this folder is `vendor/circuit-kit`, a copy. The pages of nanoodle.com load `web/` from there, and the command line of nanoodle-js runs `kit.mjs`. `node scripts/copy.mjs FOLDER` writes the copy, and with `--check` it says whether the two are the same.

Checks circuit boards and printable cases that a model wrote as code, and makes the files to order and print them. The Circuit and Case steps of nanoodle use it. There are two editions, with one engine, the same jobs and the same answers:

- **for Node**: `kit.mjs`, a program of its own that nanoodle starts.
- **for the browser**: the folder `web/`, which a website serves as it is. Everything then runs in the visitor's browser.

Everything is checked in simulation and as geometry. No board from this kit has been built.

## Install the Node edition

```sh
npm install        # in this folder. 32 MB, mostly the evaluator and the 3D geometry
export NANOODLE_CIRCUIT_KIT=$PWD
```

It needs Node 22.23.5 or newer and a Chromium: an installed Chrome, one that Playwright has downloaded, or the program that `NANOODLE_CHROME` names. The package is not published, and nanoodle looks nowhere but where the variable points.

## Put the browser edition into a website

On nanoodle.com it is `/vendor/circuit-kit/web/`, with the headers in `_headers`. For another site, copy `web/`, for example as `/kit/`, and give it the headers below. Then:

```js
const { ask } = await import("/kit/kit.js");                // 5 KB, nothing else is loaded yet
const { download, error } = await ask({ do: "hello", step: "circuit" });
const answer = await ask({ do: "circuit", code }, { signal }); // signal: an AbortSignal that stops it at once
```

- `hello` loads nothing. It says with `download` how many bytes come over the line before the first run, and with the error `missing-tool` what this browser cannot do. A case needs WebGL 2.
- The first `contract` of a step loads all files that the work after it needs, about 7 MB for a circuit, and without them there is no answer. Between a contract and the first run somebody pays a model for a design, so a file that is missing has to show before that.
- The files keep their names, and `kit.js` knows the hash of each, so a page never mixes two versions. The browser opens the engine by its address, so the engine has the number of its build and does no work for a page with another one. After an update, a page that was open for long says that it has to be loaded again.
- When `signal` stops a job, `ask` throws `signal.reason`, and the worker and the frames are gone. A job ends by itself after 300 s.
- While a circuit runs, the processes of the page take about 1.35 GB of memory in Chromium, measured with boards of 10 and of 41 parts. At the end the worker and the frames are gone. So run one job after the other.
- It knows only the parts that the kit has a drawing of. That is the biggest difference to the Node edition: see "The drawings of the parts".

### Headers

Three files need headers of their own. `kit.js` opens the worker and the frame by their addresses, so that each of them brings its own policy and does not take over the one of the page. The page itself needs, in its own policy, `script-src 'self'`, `worker-src 'self'`, `frame-src 'self'` and `connect-src 'self'`, and nothing that is unsafe.

```_headers
/kit/*
  Cache-Control: public, max-age=0, must-revalidate
/kit/engine.js
  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src https://jlcsearch.tscircuit.com; frame-ancestors 'none'
/kit/frame.html
  Content-Security-Policy: default-src 'none'; script-src blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; worker-src blob:; img-src data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; sandbox allow-scripts; frame-ancestors 'self'
/kit/frame
  Content-Security-Policy: default-src 'none'; script-src blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; worker-src blob:; img-src data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; sandbox allow-scripts; frame-ancestors 'self'
```

- `engine.js` is the engine. It runs no code of a model. It reaches the one address in its policy and nothing else.
- `frame.html` is the locked frame for such code: no network at all, and with `sandbox` an origin of its own, also for somebody who opens it without the attribute. The line for `/kit/frame` is for hosts that take `.html` off the address. Where a site forgets these headers, the frame's own `<meta>` policy still forbids the network, and its script does nothing unless the frame is locked.
- `?v=` in the addresses is the hash of the file, so the files may also be kept for longer. `kit.js` itself may not.

`node test/serve.mjs` serves `web/` with these headers, next to a page with the policy of the nanoodle editor.

## The jobs

In Node, `kit.mjs` is the only entry. It reads one job, a line of JSON, from its input, writes one answer, a line of JSON, and ends. It exits with 1 when the answer holds an `error`.

```sh
echo '{"do":"hello"}' | node kit.mjs
```

| job | answer |
|---|---|
| `{ do: "hello", step? }` | `{ api, version }` when everything is here and, in Node, Chromium starts with its sandbox. With `step: "case"` it also has to draw in 3D. In the browser also `download`, see above |
| `{ do: "contract", step: "circuit" }` | `text`: what a model has to know to write a circuit |
| `{ do: "contract", step: "case", circuit }` | `text`: the same for a case, with the board it goes around |
| `{ do: "parts", queries, offline? }` | `text`: parts that the supplier has in stock, for the prompt of a model. `queries` are up to 8 texts of up to 60 letters, such as `"pdm microphone"`. For each there are up to 4 parts, one on a line: number, maker's name, package, stock, price, what it is, how to write its footprint, and the pins with their names from its drawing. In the browser the parts that the kit has a drawing of come first, and only when there is none are others named, with a word that no board can be finished with them there. When the parts search is not reached, `text` is empty and `note` says why |
| `{ do: "circuit", code, offline? }` | the result of a circuit, see below |
| `{ do: "case", code, circuit, mesh? }` | the result of a case, with `size`: how wide, deep and high the object is in mm. `circuit` is the text from a circuit's outputs, `mesh` its 3D model as a data: URL |

Every answer carries `api` (now 1) and `version`. An error is `{ error: { code, message } }` with the code `missing-tool`, `invalid-input` or `failed`.

A result is `{ ok, checks, report, outputs }`:

- `checks` has `{ ok, why }` for every check. `ok` is `true`, `false`, or `null` for a check that could not be made. **`null` is not a pass**, and the result's own `ok` is only `true` when every check is.
- `report` is the text for people and for the model that repairs the code.
- `counts`, only for a circuit: how many parts of each kind are on the board, such as `{ LED: 12, resistor: 16 }`. It is there as soon as the code runs, also when the wires could not be laid, so that a repair that takes parts away can be seen. A light that is on the board and not wired is counted, and fails `leds` and `pins_connected`.
- `outputs` has files as data: URLs and everything else as text. Circuit: `board` and `schematic` (PNG), `model` (GLB), `files` (ZIP), `parts`, `netlist`, `circuit`. Case: `image` (PNG), `model` (GLB, with the board inside), `files` (ZIP).

What is missing could not be made. `files` is missing whenever a check failed: a board with a known fault gets no files that a factory would take, and a case around such a board gets none to print. With a check that could not be made the files are there, and the text in the ZIP says what is open. The pictures of such a result carry a banner.

## How a circuit is checked

1. The code runs without wires. That takes seconds. Every check that needs no copper is made then, and when one fails the job ends there: `routed` stays `null` and says that the wires come later.
2. When all of them hold, the kit's own router lays the wires (`engine/circuit-router.mjs`). It needs seconds, and it lays the same wires each time and in both editions. Pads over a copper area of their net only get a short piece and a via, and the area is cut again around the new wires (`engine/circuit-copper.mjs`). The first try keeps the widths that the code states. Where it finds no way it tries up to six times more, with thinner wires and smaller vias that the factory still makes at the standard price, and `design_rules` says then how much is thinner. No clock decides how often it tries. Before that, lines are laid across the board: where more wires have to cross one than can fit, no router starts at all, and `routed` says how wide the board has to be there (`engine/circuit-necks.mjs`).
3. The result goes through all checks, like that of any router. The distances that router and checks keep to are in one place, `engine/circuit-rules.mjs`, with their source. `engine/circuit-apart.mjs` measures all nets against each other once more, with their true widths, because the library overlooks some places between two wide wires. It also says what a person should know, such as a wire below the head of a screw. Wires go around those heads where they can, and the pad below a chip that carries its heat gets vias down to its copper area. `npm run test:wires` has the boards and cases for this.
4. When our own router does not end without a fault, those of tscircuit follow in the rest of the 100 s: the usual one and `beta_pipeline1` at the same time, then `beta_pipeline7`, `beta_pipeline4` and `beta_pipeline5`. The first board without a fault is taken, and a router that laid no wire at all counts as not finished. Which of them that is depends on how busy the computer is.
5. When no router finishes, the other checks keep their results, `routed` fails, and the picture shows the board without wires and says so. The report names the places that are too full: between which parts, which wires want through and how many fit, and where a part can go to make room. It never asks to leave out a part.

`router` in a job picks one of them, for tests: `kit` is our own, and the others are `usual` and the names above.

Five checks are easily misread:

- `parts` is `null` when a part of the contract's table has run out, or has fewer than 5 boards need, and the table has nothing else for the job. No repair of the code can help there. The report names the part, its stock and the day, and says to wait. Where a part on the same pads is better stocked, it says who could find out how the factory turns that one. A part that the code chose itself is a fault when it runs out, as before.
- `current` and `high_current` are `null` when something hangs on a supply and nobody says how much it takes. To delete a number from `ratings` is no way to make them hold.
- `high_current`: a supply that gives more than 1 A, by what `ratings` say of it or of its plugs, must come in through a connector that can carry it, and reach every plug through copper wide enough by IPC-2221 for 20 °C of warming, on outer copper of 35 µm. The width is measured on cells of 0.25 mm, which is right within 5 % or 0.05 mm, and 10 % less than needed still passes. It does not know how warm the surroundings are.
- `module_pins`: `null` for a module whose order of pins the engine does not know, and for a header that a person fits when nobody says what goes on it.
- `plug_ins` also looks at the side where sockets and terminals open. The engine knows that side from the kit's own drawing. For other parts it takes, in the Node edition, arrows in the supplier's drawing and the way the body of a lying connector reaches out. Where none of them says it, the report names the part.

In Node, end the program to stop a job. Chromium ends with it, and it also ends by itself when whoever started it is gone.

- `footprints` and `pin_names` compare the board with the drawing of the chosen part. Without one they are `null`.

And of a case:

- `lights`: the code names, in `lights`, where the light of every LED is meant to be seen. The check measures how far that is, the narrowest place on the way, and how much of the light fits through it in a straight line. A light that the code does not name leaves the check `null`. How bright it gets in a room is not worked out.
- `buttons`: a button is pressed from above. A loose part over it counts when somebody can push it from above, near the button and not more than 15 mm deep.

## The drawings of the parts

The pads, holes, pin names, outlines, heights, marks and simple 3D bodies are our own. `drawings/parts.mjs` is the source, for people to read and to change: for each part the address of the maker's datasheet, the pages, the numbers that were read there, whether the pads are the maker's recommended ones or were drawn from the contacts in the package drawing, and by which rule. Parts in a standard package take their pads from the open patterns of tscircuit (MIT), and the source has the maker's numbers beside them. `scripts/drawings.mjs` makes `web/drawings.json` from it, and stops when pads touch, when print lies on a pad, when a part of the table in `CONTRACT-circuit.md` is missing, when a pattern does not lie on the pads that the maker recommends, or when a turn is not the one of the tape. `node scripts/drawings.mjs --from FOLDER` lists all of them.

There are drawings of

- every part in the table of `CONTRACT-circuit.md`, and a timer, a JST XH socket and a header with 2 pins, 25 numbers,
- every plain resistor and every ceramic capacitor in 0402, 0603, 0805 and 1206, whatever its number.

**How a part is turned.** `cpl.csv` tells the factory how far each part is turned, counted from where the factory's own drawing of that number has it. Get that wrong, and a part is soldered on turned by 90 or 180 degrees. So each part in the source has one number, `zero`: how far the drawing from the datasheet has to be turned to lie as the factory has it, and `zeroFrom` says how that was found. It was measured by laying our pads over the supplier's drawing of the part, by their numbers. Only the angle was taken from there.

There is a second witness. The factory's own rule is that a part lies at 0 as it lies in its tape, with the tape running upwards and the feed holes on the left ([question 3 and its pictures](https://jlcpcb.com/help/article/pcb-assembly-faqs-part-2)). Where a maker's sheet shows the tape, `tape` in the source has the angle that follows from it, and the build stops when the two differ. For parts without a tape, such as headers and terminals, and for sheets that do not show it, the measurement is the only witness: the list of `scripts/drawings.mjs` says "measured only". What the factory's preview shows was not looked at, because that needs an upload to an account. The factory says that its people turn a part by the marks printed on the board when the file is wrong, and our marks (the dot at pin 1, the +, the bar at the cathode) come from the datasheets. The report goes on naming the parts to compare in the preview.

**Three parts are drawn and left out**, because their turn is not settled. `open` in the source says why, and the build does not put them into `web/drawings.json`:

| part | measured on the supplier's drawing | the other witness |
|---|---|---|
| C2688664, microphone MP34DT05TR-A | 270 | 180, by the tape on page 7 of the maker's sheet |
| C2678753, driver PCA9685PW,118 | 0 | 90, by the order code on page 4 of the maker's sheet |
| C72484, flat capacitor 10 uF 25 V | 90 | 270, by three public lists of corrections. The sheet shows no tape |

To bring one back, somebody with an account at the factory looks at it in the preview of an order, without paying, sets `zero` to what lies right there and takes the line `open` away. The browser edition cannot finish a board with one of them before that. The Node edition still can, as with any other part: it takes the supplier's drawing and its turn, and the report says that nobody should pay before the part was looked at in the preview.

**Few in stock.** A settled turn counted more than a large stock when these were chosen. Numbers change, so the parts search is asked for every board:

| part | in stock at the factory | better stocked, on the same pads, and not settled |
|---|---|---|
| C2969844, microphone IMP34DT05TR | 88 on 2 January 2027 | C2688664, MP34DT05TR-A (498) |
| C92206, driver PCA9685PW/Q900 | 37 on 2 January 2027 | C2678753, PCA9685PW,118 (2860) |

About twenty microphones were looked at for that place: digital (PDM), with the sound hole in the lid, and sold by the factory. For this one alone the two witnesses agree. It needs a clock of 1.2 to 3.25 MHz (page 3 of its sheet). CircuitPython makes 64 times the `sample_rate` on an RP2040 (`OVERSAMPLING` in `ports/raspberrypi/common-hal/audiobusio/PDMIn.c`), so 24000 gives 1.536 MHz, and the usual 16000 is too slow.

**Solder paste.** `engine/circuit-paste.mjs` is the one place that says what the stencil leaves open, and it names the page for each rule. tscircuit opens about half of every pad; the makers draw more:

- a pad is open as a whole,
- a pad with both sides longer than 1.7 mm, on a part with more than two pads, is divided into windows with strips of 0.2 mm between them, such as the tab of the regulator,
- an LED on one large and one small pad gets 80 % of each side on both.

When JLCPCB places the parts, its people make the stencil [by their own rules](https://jlcpcb.com/help/article/smt-stencil-data-prepared-for-smt-orders) and not from this layer. It counts for a stencil that somebody orders alone, or at another factory.

**Any other part.** The Node edition asks `easyeda.com`, the library of the supplier, for it, on the computer of the person who runs it. That drawing goes into the board and stays in the cache on that computer, and the text in the ZIP names where it came from. None of them is in this repository or in `web/`: the notice of the library speaks of use in the supplier's own programs, and does not clearly allow to hand its drawings out. `engine/circuit-supplier.mjs` is the only file that knows about it, and the browser edition does not have it.

The browser edition has no drawing of such a part and says so: `footprints`, `pin_names` and, for a connector, `plug_ins` are `null` with the name of the part. When it has `footprint="jlcpcb:..."`, its pads are missing on the board, so the wires are not laid either and there are no files. It is never a pass. So in the browser a board is made of the parts above and of ready modules in sockets. Asked for anything else, such as a pressure sensor, the parts search names some and says that no board can be finished with them there.

**To add a part**, add it to `drawings/parts.mjs` with its datasheet, run `node scripts/build.mjs`, and look at the board that `test/rows.tsx` or your own design gives. `test/drawings.txt` has every pad, pin and turn, and a test fails when one of them changes: when the change is meant, `node test/drawings.mjs --write` takes it over. Another test fails when a record of the supplier's library stands in any file.

## Where the code of the model runs

Never where it could reach something of the person: not in Node, not in the page.

1. Circuit code and case code are first only parsed, with the parser of Babel.
2. They run in a worker inside a frame with `sandbox="allow-scripts"`. Its origin is nobody's: no storage, no cookies, no page around it. Its policy allows no network.
3. The engine outside answers the questions of the evaluator to the parts search, and nothing else.
4. Only data comes back. The engine checks it and makes the files from it.

The Node edition opens the same frame in a page of a headless Chromium with the browser's own sandbox on. nanoodle starts it without the keys in its environment. If Chromium cannot start its sandbox, the kit refuses to work. `NANOODLE_CHROME_NO_SANDBOX=1` turns the sandbox off, for a container that holds nothing else.

The tests try to get out from both kinds of code, in both editions.

## What goes over the network

A circuit's part numbers and values go to the parts search at `jlcsearch.tscircuit.com`. The Node edition also asks `easyeda.com` for a part that the kit has no drawing of, and `modules.easyeda.com` for its 3D model. The browser edition asks neither. The search words come from the code of the model, at most 120 letters each, and one circuit can ask 600 questions. The `parts` job sends its queries there too. In Node it asks for at most 24 drawings, because the supplier refuses to answer for a while after about 40 in a few minutes. In the browser the parts search sees the visitor's own address, as with any page. Nothing else is sent, and nothing at all for a case or with `offline`.

Answers are kept for the next run, stock and prices for a day: in Node in `~/.cache/nanoodle-circuit-kit` (or the folder that `NANOODLE_CIRCUIT_CACHE` names), in the browser in the cache `nanoodle-circuit-kit-1` of the site, at most 400 answers.

## What is in the folder

- `engine/`: what both editions share. `circuit*.mjs` and `case*.mjs` are the two engines, `host.mjs` says what an edition has to bring, and `page/` has what runs in the locked frame.
- `node/` and `kit.mjs`: the Node edition. `web-src/`: the browser edition.
- `CONTRACT-circuit.md`, `CONTRACT-case.md`: what the model reads.
- `drawings/parts.mjs`: our drawings of the parts, and the datasheets they come from.
- `web/`: built, to be served as it is. The Node edition runs the same bundles from there.
- `vendor/`: the converters for Node, built, and `LICENSES.txt`.
- `scripts/build.mjs` writes `web/` and `vendor/` again. It takes the packages from `scripts/node_modules` (`npm install` in `scripts`, 900 MB), or from another folder with `--from`. `--check` only says whether they are up to date.
- `scripts/copy.mjs FOLDER` makes the folder a copy of this one, and with `--check` only says whether it is.
- `test/`: `smoke.mjs` for the Node edition, `web.mjs` for the browser edition, `parity.mjs` for the same designs through both, `designs/` with what it takes, `drawings.txt` with the pads, pins and turns as they were last compared with the datasheets.

`LICENSES.txt` lists 135 packages with their licences, and 39 more that some of them carry inside their own files. The build finds those by the names that are left in the files, and stops when `scripts/licences/inside` has nothing for one. A package that came already packed leaves no name, so that list can miss one: `rbush`, `quickselect` and `easyeda` were found by hand. The last one is a converter of tscircuit: program code under MIT, and no drawing. Two of them state a licence and bring no text of it: `circuit-to-svg` and `boolbase`, both ISC. The package `@tscircuit/infgrid-ijump-astar`, for which no licence was found, is not in the bundles: its older routers, which the kit does not use, are replaced by an error.

## The two editions side by side

`npm run test:parity` sends nine designs through both: three finished ones, four candles that models made, and two boards with faults. With the same answers of the supplier, every check with its reason, the counts, the size, the 3D models and every file in the ZIPs are equal, byte for byte except for dates. Pictures are not: letters and edges are painted anew by each browser, and differ by less than one step of 255 in the mean.

None of the nine has a part whose turn is not settled. If one gets such a part, only Node makes files for it, so the two answers are not compared: the test looks that the browser does not let such a board pass, and that Node says what has to be looked at.

Without the answers held still, two runs differ in the same way as two runs of one edition: the stock changes. A board that our own router cannot finish can differ too, because then the quicker of two routers wins. Firefox works out some coordinates to other last digits.
