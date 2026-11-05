# Pour Claude : dépôt PUBLIC, code seulement

Coulisses est l'app de maintenance du système d'assistants et de l'app carte de vie : une colonne « État » en lecture
seule, et « Piloter » (18/10) : des boutons sans IA vers le serveur (état, relancer, pause, reprendre, journal, alertes).
L'adresse du serveur et la clé de pilotage se saisissent sur l'appareil ; elles ne sont jamais écrites dans le code.
Aucune commande d'activation : un flux jamais lancé s'active dans l'éditeur du serveur.
Ce dépôt est public (GitHub Pages) : il ne contient que le code (`index.html`, `app.js`, `piloter.js`, `style.css`,
`sw.js`, manifeste, icônes abstraites — trois traits sur bleu, famille de l'étincelle de LIFE —, polices `fonts/`).

Interdit ici, même temporairement : données, noms de workflows ou d'assistants, noms de personnes, comptes,
adresses, captures d'écran, clés ou jetons. L'état affiché vient de `etat.json` dans un dépôt privé, lu avec un
jeton en lecture seule que la personne colle elle-même ; il n'est jamais écrit dans le code.
Tout texte reçu est affiché avec textContent (jamais innerHTML). La source de travail est gardée dans un
dépôt privé ; elle est recopiée ici telle quelle.

Diagnostiquer / Réparer (29/10) : Diagnostiquer demande à Cocon une cause lisible (lecture seule) ; Réparer ne propose, après confirmation, que
l'action retenue (relancer un flux actif, reprendre une pause posée d'ici, libérer un verrou). Jamais d'activation.

Code de Cocon (29/10) : la carte « Code de Cocon » de Piloter a un bouton « Mettre à jour Cocon maintenant » ; il envoie la commande `maj_code`
(lancer = true) qui demande à Cocon de prendre tout de suite la dernière version de `main` (code des nœuds seulement), puis affiche le résultat
(SUCCÈS / ÉCHEC avec ancien code remis / à jour). Jamais d'activation de flux. Au plus une demande toutes les 2 minutes.
