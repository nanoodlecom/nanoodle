const locales = ["es","fr","de","pt","ja"];
// Rows follow the order of locales. The editor and player share noodle_lang.
const translations = {
  "Creative apps": ["Apps creativas","Applications créatives","Kreativ-Apps","Apps criativos","クリエイティブアプリ"],
  "Browse apps": ["Explorar apps","Parcourir les applications","Apps entdecken","Explorar apps","アプリを探す"],
  "Apps": ["Apps","Applis","Apps","Apps","アプリ"],
  "My apps": ["Mis apps","Mes applis","Meine Apps","Meus apps","マイアプリ"],
  "Editor": ["Editor","Éditeur","Editor","Editor","エディタ"],
  "Language": ["Idioma","Langue","Sprache","Idioma","言語"],
  "Free on this device": ["Gratis en este dispositivo","Gratuit sur cet appareil","Kostenlos auf diesem Gerät","Grátis neste dispositivo","この端末で無料"],
  "Stitch a name patch": ["Borda un nombre","Brodez un prénom","Namensaufnäher gestalten","Borde um nome","名前のワッペンを作る"],
  "Your text": ["Tu texto","Votre texte","Dein Text","Seu texto","テキスト"],
  "Lettering": ["Letras","Lettrage","Schrift","Letras","書体"],
  "Fabric": ["Tela","Tissu","Stoff","Tecido","生地"],
  "Save JPG": ["Guardar JPG","Enregistrer JPG","JPG speichern","Salvar JPG","JPGを保存"],
  "Remix": ["Remezclar","Remixer","Remix","Remixar","リミックス"],
  "Agent": ["Agente","Agent","Agent","Agente","エージェント"],
  "Explore apps": ["Explora las apps","Explorer les applications","Apps entdecken","Explore os apps","アプリを探す"],
  "Use an app, remix its workflow or give it to your agent.": ["Usa una app, adapta su flujo o pásaselo a tu agente.","Utilisez une application, adaptez son flux ou confiez-le à votre agent.","Nutze eine App, passe ihren Workflow an oder gib ihn an deinen Agenten weiter.","Use um app, adapte o fluxo ou passe-o ao seu agente.","アプリを使ったり、ワークフローを編集したり、エージェントに渡したりできます。"],
  "Search apps": ["Buscar apps","Rechercher une application","Apps suchen","Buscar apps","アプリを検索"],
  "Filter apps": ["Filtrar apps","Filtrer les applications","Apps filtern","Filtrar apps","アプリを絞り込む"],
  "All apps": ["Todas","Toutes","Alle Apps","Todos","すべて"],
  "Free on device": ["Gratis en el dispositivo","Gratuit sur l’appareil","Lokal kostenlos","Grátis no dispositivo","端末で無料"],
  "Image": ["Imagen","Image","Bild","Imagem","画像"],
  "Video": ["Vídeo","Vidéo","Video","Vídeo","動画"],
  "Audio": ["Audio","Audio","Audio","Áudio","音声"],
  "Free": ["Gratis","Gratuit","Kostenlos","Grátis","無料"],
  "Uses credits": ["Usa saldo","Utilise des crédits","Kostet Guthaben","Usa saldo","クレジット使用"],
  "Results": ["Resultados","Résultats","Ergebnisse","Resultados","結果"],
  "No matching apps": ["No hay apps que coincidan","Aucune application trouvée","Keine passenden Apps","Nenhum app encontrado","該当するアプリがありません"],
  "Show all apps": ["Ver todas las apps","Voir toutes les applications","Alle Apps anzeigen","Ver todos os apps","すべてのアプリを表示"],
  "Workflow editor": ["Editor de flujos","Éditeur de flux","Workflow-Editor","Editor de fluxos","ワークフローエディタ"],
  "Guide": ["Guía","Guide","Anleitung","Guia","ガイド"],
  "Privacy and terms": ["Privacidad y condiciones","Confidentialité et conditions","Datenschutz und Bedingungen","Privacidade e termos","プライバシーと利用規約"],
  "View full image": ["Ver imagen completa","Voir l’image entière","Ganzes Bild ansehen","Ver imagem inteira","画像全体を表示"],
  "Close": ["Cerrar","Fermer","Schließen","Fechar","閉じる"],
  "Apricot on denim": ["Albaricoque sobre azul vaquero","Abricot sur denim","Apricot auf Jeansblau","Damasco sobre jeans","デニムにアプリコット"],
  "Cream on red": ["Crema sobre rojo","Crème sur rouge","Creme auf Rot","Creme sobre vermelho","赤にクリーム色"],
  "Lime on plum": ["Lima sobre ciruela","Vert citron sur prune","Limette auf Pflaume","Lima sobre ameixa","プラムにライム"],
  "Pink on teal": ["Rosa sobre verde azulado","Rose sur bleu canard","Rosa auf Petrol","Rosa sobre verde-petróleo","青緑にピンク"],
  "Script": ["Manuscrita","Manuscrite","Schreibschrift","Cursiva","筆記体"],
  "Open this design in the workflow editor": ["Abrir este diseño en el editor de flujos","Ouvrir ce motif dans l’éditeur de flux","Diesen Entwurf im Workflow-Editor öffnen","Abrir este desenho no editor de fluxos","ワークフローエディタで開く"],
  "Get a command for your agent": ["Obtener un comando para tu agente","Obtenir une commande pour votre agent","Befehl für deinen Agenten abrufen","Obter um comando para seu agente","エージェント用のコマンドを取得"],
  "Type a name to start.": ["Escribe un nombre para empezar.","Saisissez un prénom pour commencer.","Gib zuerst einen Namen ein.","Digite um nome para começar.","名前を入力してください。"],
  "Stitching…": ["Bordando…","Broderie en cours…","Wird gestickt…","Bordando…","刺しゅう中…"],
  "Couldn’t draw the patch. Try another word or reload.": ["No se pudo bordar. Prueba otra palabra o recarga la página.","Échec de la broderie. Essayez un autre mot ou rechargez la page.","Der Aufnäher konnte nicht erstellt werden. Wähle ein anderes Wort oder lade die Seite neu.","Não foi possível bordar. Tente outra palavra ou recarregue a página.","ワッペンを作成できませんでした。別の言葉を試すか、再読み込みしてください。"],
  "One photo, three ads": ["Una foto, tres anuncios","Une photo, trois publicités","Ein Foto, drei Anzeigen","Uma foto, três anúncios","1枚の写真から3種類の広告"],
  "Animate a pixel fox": ["Anima un zorro de píxeles","Animer un renard en pixels","Einen Pixelfuchs animieren","Anime uma raposa em pixels","ドット絵のキツネを動かす"],
  "Restore an old photo": ["Restaura una foto antigua","Restaurer une photo ancienne","Ein altes Foto restaurieren","Restaure uma foto antiga","古い写真を修復する"],
  "Loop a soundtrack": ["Repite la banda sonora","Mettre un son en boucle","Tonspur in Schleife abspielen","Repita uma trilha sonora","音声をループさせる"],
  "Animate a miniature": ["Anima una miniatura","Animer une maquette","Eine Miniatur animieren","Anime uma miniatura","ミニチュアを動かす"],
  "Save four video stills": ["Guarda cuatro fotogramas","Extraire quatre images d’une vidéo","Vier Einzelbilder speichern","Salve quatro quadros do vídeo","動画から静止画を4枚保存"],
  "Draw an SVG sticker": ["Dibuja una pegatina SVG","Dessiner un autocollant SVG","Einen SVG-Sticker zeichnen","Desenhe um adesivo SVG","SVGステッカーを作る"],
  "Write a two-voice play": ["Escribe un diálogo radiofónico","Écrire une pièce à deux voix","Ein Hörspiel für zwei Stimmen","Escreva uma peça para duas vozes","二人のラジオドラマを書く"],
  "Join two clips": ["Une dos vídeos","Assembler deux vidéos","Zwei Clips verbinden","Junte dois clipes","2つの動画をつなぐ"],
  "Print a scene three ways": ["Una escena en tres estilos","Une scène en trois styles","Eine Szene in drei Stilen","Uma cena em três estilos","同じ風景を3つの画風で描く"],
  "Cut a sound bite": ["Recorta un audio","Découper un extrait sonore","Einen Tonclip schneiden","Recorte um trecho de áudio","音声の一部を切り出す"],
  "Turn day into night": ["Del día a la noche","Du jour à la nuit","Vom Tag zur Nacht","Do dia para a noite","昼を夜に変える"],
  "Make a looping GIF": ["Crea un GIF en bucle","Créer un GIF en boucle","Ein Endlos-GIF erstellen","Crie um GIF em loop","ループGIFを作る"],
  "Score three scenes": ["Pon música a tres escenas","Mettre trois scènes en musique","Drei Szenen vertonen","Coloque música em três cenas","3つのシーンに音楽を付ける"],
  "Continue a storyboard": ["Continúa un guion gráfico","Continuer un storyboard","Ein Storyboard fortsetzen","Continue um storyboard","絵コンテの続きを作る"],
  "Make it snow": ["Haz que nieve","Faire tomber la neige","Schnee hinzufügen","Faça nevar","雪を降らせる"],
  "Make a square post, a wide banner and a portrait poster from one product photo and two lines of copy.": ["Crea un post cuadrado, un banner y un cartel vertical con una foto y dos líneas de texto.","Une photo et deux lignes de texte pour un post carré, une bannière et une affiche verticale.","Ein Produktfoto und zwei Textzeilen für einen quadratischen Post, ein Banner und ein Hochformatposter.","Crie um post quadrado, um banner e um cartaz vertical com uma foto e duas linhas de texto.","商品写真と2行のコピーから、正方形の投稿、横長バナー、縦長ポスターを作ります。"],
  "Repair a scan, then compare the repaired face with the original.": ["Restaura un escaneo y compara el rostro con el original.","Restaurez une photo numérisée et comparez le visage avec l’original.","Repariere einen Scan und vergleiche das Gesicht mit dem Original.","Restaure uma foto digitalizada e compare o rosto com o original.","スキャンした写真を修復し、顔を元の写真と比較できます。"],
  "Replace a video’s sound with an audio track that repeats if it ends early.": ["Cambia el sonido del vídeo por una pista que se repite hasta el final.","Remplacez le son par une piste qui se répète jusqu’à la fin de la vidéo.","Ersetze den Videoton durch eine Spur, die sich bei Bedarf wiederholt.","Troque o som do vídeo por uma faixa que se repete até o final.","動画の音声を差し替えます。音声が短ければ、動画の最後まで繰り返します。"],
  "Build a tiny world from text, animate it and add matching sound effects.": ["Describe un mundo en miniatura, anímalo y añade efectos de sonido.","Décrivez un monde miniature, animez-le et ajoutez des bruitages.","Beschreibe eine Miniaturwelt, animiere sie und füge passende Geräusche hinzu.","Descreva um mundo em miniatura, anime a cena e adicione efeitos sonoros.","文章から小さな世界を作り、動きと効果音を加えます。"],
  "Save pictures at 0, 2.5, 5 and 7.5 seconds to see how a video changes.": ["Guarda fotogramas a los 0, 2,5, 5 y 7,5 segundos para ver cómo cambia el vídeo.","Enregistrez les images à 0, 2,5, 5 et 7,5 secondes pour comparer les plans.","Speichere Bilder nach 0, 2,5, 5 und 7,5 Sekunden und vergleiche sie.","Salve quadros em 0, 2,5, 5 e 7,5 segundos para ver como o vídeo muda.","0秒、2.5秒、5秒、7.5秒の映像を静止画として保存し、変化を見比べます。"],
  "Draw a sticker from text and convert the image to vector shapes.": ["Describe una pegatina y convierte la imagen en formas vectoriales.","Décrivez un autocollant et convertissez l’image en formes vectorielles.","Beschreibe einen Sticker und wandle das Bild in Vektorgrafiken um.","Descreva um adesivo e converta a imagem em formas vetoriais.","文章からステッカーを描き、画像をベクター形式に変換します。"],
  "Turn a story idea and casting notes into a spoken scene.": ["Convierte una idea y las indicaciones de voz en una escena hablada.","Transformez une idée de récit et des indications de voix en scène dialoguée.","Mach aus einer Idee und Hinweisen zu den Stimmen eine gesprochene Szene.","Transforme uma ideia e indicações de voz em uma cena falada.","物語のアイデアと配役の指示から、音声付きのシーンを作ります。"],
  "Cut from one camera angle to another while keeping the sound from each shot.": ["Cambia de ángulo y conserva el sonido de cada toma.","Passez d’un angle à l’autre en gardant le son de chaque prise.","Wechsle die Perspektive und behalte den Ton jeder Aufnahme.","Mude o ângulo da câmera e preserve o som de cada tomada.","各カットの音を残しながら、カメラの視点を切り替えます。"],
  "Draw a paper scene, repaint it in watercolor and carve it as a woodcut. Save all three side by side.": ["Crea una escena de papel, una acuarela y un grabado. Guarda las tres versiones juntas.","Créez une scène en papier, à l’aquarelle et en gravure sur bois. Enregistrez les trois versions côte à côte.","Gestalte eine Szene aus Papier, als Aquarell und als Holzschnitt. Speichere alle drei nebeneinander.","Crie uma cena em papel, aquarela e xilogravura. Salve as três versões lado a lado.","紙細工、水彩画、木版画で同じシーンを描き、横に並べて保存します。"],
  "Extract a video’s audio, then save a three-second section as a WAV file.": ["Extrae el audio de un vídeo y guarda tres segundos en formato WAV.","Extrayez le son de la vidéo et enregistrez trois secondes au format WAV.","Löse den Ton aus einem Video und speichere drei Sekunden als WAV-Datei.","Extraia o áudio do vídeo e salve três segundos em um arquivo WAV.","動画から音声を取り出し、3秒間をWAVファイルとして保存します。"],
  "Draw two views of the same place and animate the change in light.": ["Dibuja dos vistas del mismo lugar y anima el cambio de luz.","Créez deux vues du même lieu et animez le changement de lumière.","Zeichne denselben Ort zweimal und animiere den Lichtwechsel.","Desenhe duas versões do mesmo lugar e anime a mudança de luz.","同じ場所を2通りに描き、光の移り変わりをアニメーションにします。"],
  "Make two looping GIFs with the same cast and compare their timing.": ["Crea dos GIF en bucle con los mismos personajes y compara el ritmo.","Créez deux GIF animés avec les mêmes personnages et comparez leur rythme.","Erstelle zwei GIFs mit denselben Figuren und vergleiche das Tempo.","Crie dois GIFs em loop com os mesmos personagens e compare o ritmo.","同じ登場人物で2つのループGIFを作り、動きのタイミングを比較します。"],
  "Join three clips and play one piece of music over the whole sequence.": ["Une tres vídeos con una sola pista musical de principio a fin.","Assemblez trois clips avec une seule musique du début à la fin.","Verbinde drei Clips und hinterlege sie mit einem durchgehenden Musikstück.","Una três clipes com uma única música do início ao fim.","3本の動画をつなぎ、全編に1曲の音楽を流します。"],
  "Make two frames, review their continuity and revise the second frame.": ["Crea dos viñetas, revisa la continuidad y corrige la segunda.","Créez deux images, vérifiez leur continuité et retouchez la seconde.","Erstelle zwei Bilder, prüfe den Übergang und überarbeite das zweite Bild.","Crie dois quadros, verifique a continuidade e ajuste o segundo.","2コマを作成してつながりを確認し、2コマ目を修正します。"],
  "Build a snow-free clip in three seconds of screen time. Add falling snow to that same clip.": ["Crea un vídeo de tres segundos sin nieve y luego añade una nevada.","Créez un clip de trois secondes sans neige, puis faites tomber la neige.","Erstelle einen dreisekündigen Clip und lass es darin schneien.","Crie um clipe de três segundos sem neve e depois acrescente neve caindo.","雪のない3秒の動画を作り、その映像に降る雪を加えます。"],
};
function preferred(){
  const preferences = [new URLSearchParams(globalThis.location?.search).get("lang")];
  try { preferences.push(localStorage.getItem("noodle_lang")); } catch {}
  preferences.push(...(globalThis.navigator?.languages || []));
  for (const code of preferences) {
    const base = code?.toLowerCase().split("-")[0];
    if (base === "en" || locales.includes(base)) return base;
  }
  return "en";
}
export const language = preferred();
export function translate(key, lang = language) {
  return translations[key]?.[locales.indexOf(lang)] ?? key;
}
