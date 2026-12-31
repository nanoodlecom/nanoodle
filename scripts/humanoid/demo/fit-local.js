// Optional local model. The preview and joint plan go through exactly the
// same isolated frame and Patchling edit as a Skeleton card. No provider
// configuration, model download or API key is read by this demo.
function mountFitter() {
  const dialog = $("fitDialog");
  let request, result;
  const progress = (text, failed = false) => {
    const line = $("fitProgress");
    line.textContent = text;
    line.dataset.error = String(failed);
    line.hidden = !text;
  };
  const review = (value) => {
    result = value;
    $("fitInputs").hidden = !!value;
    $("fitReview").hidden = !value;
    for (const id of ["editFit", "saveFit", "animateFit"]) $(id).hidden = !value;
    $("runFit").hidden = !!value;
    if (value) {
      $("jointSheet").src = value.sheet;
      $("fitReport").textContent = value.report.replace(" Connect the model to Moveset to try the joints.", "");
    } else {
      $("jointSheet").removeAttribute("src");
      $("fitReport").textContent = "";
    }
    progress("");
    dialog.scrollTop = 0;
  };
  const edit = () => {
    review(null);
    const pick = $("staticGLB").files[0];
    $("staticName").textContent = pick?.name || "Bracken.glb";
    $("useBracken").hidden = !pick;
  };
  $("openFit").onclick = () => {
    edit();
    dialog.showModal();
  };
  $("closeFit").onclick = () => dialog.close();
  dialog.onclose = () => {
    request?.abort();
    review(null);
  };
  $("chooseGLB").onclick = () => $("staticGLB").click();
  $("staticGLB").onchange = edit;
  $("useBracken").onclick = () => {
    $("staticGLB").value = "";
    edit();
  };
  $("fitPort").oninput = () => {
    $("localURL").textContent = "127.0.0.1:" + ($("fitPort").value || "…");
  };
  $("editFit").onclick = () => {
    edit();
    $("jointNotes").focus();
  };
  $("saveFit").onclick = () => download(result.name + "-Skeleton.glb", result.bytes);
  $("animateFit").onclick = async () => {
    const { bytes, name } = result;
    dialog.close();
    await generateSet(bytes, name, take, speed);
    if (source === bytes) {
      $("home").click();
      select("Walk");
    }
  };
  $("runFit").onclick = async () => {
    if (request) return;
    request = new AbortController();
    const { signal } = request;
    const setBusy = (busy) => {
      $("fitFields").disabled = $("runFit").disabled = busy;
      $("closeFit").textContent = busy ? "Cancel" : "Close";
      $("closeFit").setAttribute("aria-label", busy ? "Cancel fit" : "Close skeleton fitter");
      $("runFit").textContent = busy ? "Fitting…" : "Fit skeleton";
    };
    setBusy(true);
    try {
      const port = $("fitPort").valueAsNumber;
      const model = $("fitModel").value.trim();
      const prompt = $("jointNotes").value.trim();
      const sees = $("fitVision").checked;
      if (!Number.isInteger(port) || port < 1 || port > 65535 || !model)
        throw Error("Enter the model name and a local port from 1 to 65535.");
      checkFitFields({ model, prompt });
      const pick = $("staticGLB").files[0];
      if (pick && pick.size > LIMIT) throw Error("This model is larger than 30 MB.");
      const input = pick ? new Uint8Array(await pick.arrayBuffer()) : base64ToBytes(original);
      const name = pick ? characterName(pick.name) : "Bracken";
      signal.throwIfAborted();
      const play = framePlayer({ document, signal });
      const chat = async (messages) => {
        const url = "http://127.0.0.1:" + port + "/v1/chat/completions";
        let response;
        try {
          response = await fetch(url, {
            method: "POST",
            signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
            credentials: "omit",
            referrerPolicy: "no-referrer",
            redirect: "error",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              model, messages, temperature: 0, max_tokens: 700,
              chat_template_kwargs: { enable_thinking: false },
            }),
          });
        } catch (err) {
          if (err.name === "TimeoutError") throw Error("The local model took more than three minutes.");
          throw Error("Could not reach the chat server on this computer. Check the port and browser access.");
        }
        if (!response.ok) throw Error("The local server returned HTTP " + response.status + ". Check the model name and vision setting.");
        const reply = await response.json();
        const answer = reply?.choices?.[0]?.message?.content;
        if (typeof answer !== "string" || !answer.trim()) throw Error("The local model returned no joint plan.");
        return answer;
      };
      const output = await fitCharacter(modelFile(input), glbURL(input), { model, prompt, sees },
        { signal, chat, patchling: async () => patchling, progress }, play);
      signal.throwIfAborted();
      const bytes = base64ToBytes(output.model.split(",")[1]);
      review({ name, bytes, sheet: output.sheet, report: output.report });
      $("animateFit").focus();
    } catch (err) {
      if (!signal.aborted) progress(err.message || "The fit failed.", true);
    } finally {
      setBusy(false);
      request = null;
    }
  };
}
mountFitter();
