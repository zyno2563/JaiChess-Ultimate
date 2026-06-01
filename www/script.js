/* ===================================================== */
/* FEATURE BLOCK — username, settings, coins (additive)  */
/* ===================================================== */

const HINT_COST=30;
const WIN_REWARD=20;
const START_COINS=50;

/* ===================================================== */
/* REWARDS CONFIG — single source of truth, no hardcoding */
/* ===================================================== */
const REWARDS={
humanWin:70,
draw:10,
dailyLogin:25,
firstLaunch:100,
achievement:100,
hintCost:30,
};

/* ===================================================== */
/* PROFILE MODULE — local now, API-ready later.          */
/* All coin/stats/identity access goes through here, so  */
/* swapping localStorage for a backend touches ONE place. */
/* ===================================================== */
const Profile=(function(){

const KEY="jaichess_profile";

function defaults(){
return {
id:"local-"+Date.now(),
username:"",
displayName:"",
coins:START_COINS,
wins:0,
losses:0,
draws:0,
aiWins:0,
aiLosses:0,
firstLaunchClaimed:false
};
}

function load(){
let p;
try{
const raw=localStorage.getItem(KEY);
p=raw?JSON.parse(raw):null;
}catch(e){p=null;}
if(!p){p=defaults();}
// migrate legacy single-key values if present
const legacyName=localStorage.getItem("jaichess_username");
if(legacyName&&!p.username){p.username=legacyName;p.displayName=legacyName;}
const legacyCoins=localStorage.getItem("jaichess_coins");
if(legacyCoins!==null&&p.coins===START_COINS){
const n=parseInt(legacyCoins,10);
if(!isNaN(n)){p.coins=n;}
}
// fill any missing fields from defaults (forward-compatible)
const d=defaults();
for(const k in d){if(!(k in p)){p[k]=d[k];}}
return p;
}

let state=load();

function save(){
try{localStorage.setItem(KEY,JSON.stringify(state));}catch(e){}
}

return {
get:function(){return state;},
getCoins:function(){return state.coins;},
setCoins:function(n){state.coins=n;save();},
addCoins:function(n){state.coins+=n;save();return state.coins;},
setUsername:function(name){
state.username=name;
state.displayName=name;
// keep legacy key in sync so older code paths still read a name
try{localStorage.setItem("jaichess_username",name);}catch(e){}
save();
},
getUsername:function(){return state.username;},
recordResult:function(outcome,vsComputer){
// outcome: "win" | "loss" | "draw" (from the human's perspective)
if(outcome==="win"){
state.wins++;
if(vsComputer){state.aiWins++;}
}else if(outcome==="loss"){
state.losses++;
if(vsComputer){state.aiLosses++;}
}else if(outcome==="draw"){
state.draws++;
}
save();
},
gamesPlayed:function(){return state.wins+state.losses+state.draws;},
reset:function(){state=defaults();save();}
};

})();

let soundOn=true;
let animOn=true;
let legalHintsOn=true;
let devMode=false;

/* ---------- sound engine (Web Audio, louder + clearer) ---------- */
let __audioCtx=null;
function ensureAudio(){
if(__audioCtx===null){
try{__audioCtx=new (window.AudioContext||window.webkitAudioContext)();}catch(e){__audioCtx=null;}
}
return __audioCtx;
}

function playTone(freq,durationMs,type,gainPeak){
if(!soundOn){return;}
const ctx=ensureAudio();
if(!ctx){return;}
if(ctx.state==="suspended"){ctx.resume();}
const osc=ctx.createOscillator();
const gain=ctx.createGain();
osc.type=type||"sine";
osc.frequency.value=freq;
const now=ctx.currentTime;
const peak=gainPeak||0.6;
gain.gain.setValueAtTime(0.0001,now);
gain.gain.exponentialRampToValueAtTime(peak,now+0.01);
gain.gain.exponentialRampToValueAtTime(0.0001,now+durationMs/1000);
osc.connect(gain);
gain.connect(ctx.destination);
osc.start(now);
osc.stop(now+durationMs/1000);
}

function playMoveSound(){
// soft but audible wood-knock feel
playTone(320,90,"triangle",0.5);
}

function playCaptureSound(){
// sharper, two-layer hit for clarity
playTone(180,120,"square",0.55);
setTimeout(function(){playTone(90,140,"sawtooth",0.45);},40);
}

/* game type + players + draw/counter state */
let gameType="pvp";
let aiDifficulty="medium";
let player1Name="Player 1";
let player2Name="Player 2";
let halfMoveCounter=0;
let positionHistory=[];
let threefoldReached=false;

/* move log + replay */
let moveLog=[];          // array of SAN-ish strings, one per ply
let replayIndex=-1;      // -1 = live; otherwise viewing snapshot
let replaySnapshots=[];  // board snapshots after each ply (index 0 = start)

/* ===================================================== */
/* GAME RESULT TRACKING (for result modal)               */
/* ===================================================== */
let lastGameResult=null; // {outcome, winner, coinsEarned}

function getCoins(){
if(devMode){return 999999;}
return Profile.getCoins();
}

function setCoins(n){
if(devMode){
const badge=document.getElementById("coinsBadge");
if(badge){badge.innerText="🪙 ∞";}
return;
}
Profile.setCoins(n);
const badge=document.getElementById("coinsBadge");
if(badge){badge.innerText="🪙 "+n;}
}

function addCoins(n){
if(devMode){return;}
setCoins(Profile.getCoins()+n);
}

/* ---------- username ---------- */

function getUsername(){
return Profile.getUsername()||null;
}

function refreshWelcome(){
const name=getUsername();
const el=document.getElementById("welcomeText");
if(el){el.innerText=name?("Welcome, "+name):"Welcome";}
}

function openUsernameModal(){
const input=document.getElementById("usernameInput");
if(input){input.value=getUsername()||"";}
document.getElementById("usernameModal").style.display="flex";
}

function saveUsername(){
const input=document.getElementById("usernameInput");
const name=(input.value||"").trim();
if(name===""){return;}
Profile.setUsername(name);
document.getElementById("usernameModal").style.display="none";
refreshWelcome();
}

/* ---------- settings ---------- */

function openSettings(){
backToSettingsHub();
document.getElementById("settingsModal").style.display="flex";
}

function closeSettings(){
document.getElementById("settingsModal").style.display="none";
}

/* show one settings sub-section, hide the hub + other sections */
function openSettingsSection(id){
const hub=document.getElementById("settingsHub");
if(hub){hub.style.display="none";}
const sections=document.querySelectorAll(".settings-section");
sections.forEach(function(s){s.style.display="none";});
const target=document.getElementById(id);
if(target){target.style.display="flex";}
}

/* return to the main settings list */
function backToSettingsHub(){
const sections=document.querySelectorAll(".settings-section");
sections.forEach(function(s){s.style.display="none";});
const hub=document.getElementById("settingsHub");
if(hub){hub.style.display="block";}
}

/* open settings straight to the Support section (used by the 🐞 button) */
function openSupport(){
document.getElementById("settingsModal").style.display="flex";
openSettingsSection("secSupport");
}

function applyTheme(theme){
document.body.setAttribute("data-theme",theme);
localStorage.setItem("jaichess_theme",theme);
const sel=document.getElementById("themeSelect");
if(sel){sel.value=theme;}
}

function applyThemeFromSelect(){
const sel=document.getElementById("themeSelect");
applyTheme(sel.value);
}

function toggleSound(){
soundOn=!soundOn;
localStorage.setItem("jaichess_sound",soundOn?"on":"off");
const b=document.getElementById("soundToggle");
if(b){b.innerText=soundOn?"ON":"OFF";}
}

function toggleAnim(){
animOn=!animOn;
localStorage.setItem("jaichess_anim",animOn?"on":"off");
const b=document.getElementById("animToggle");
if(b){b.innerText=animOn?"ON":"OFF";}
}

function toggleLegalHints(){
legalHintsOn=!legalHintsOn;
localStorage.setItem("jaichess_legalhints",legalHintsOn?"on":"off");
const b=document.getElementById("legalToggle");
if(b){b.innerText=legalHintsOn?"ON":"OFF";}
createBoard();
}

function toggleDevMode(){
devMode=!devMode;
localStorage.setItem("jaichess_dev",devMode?"on":"off");
const b=document.getElementById("devToggle");
if(b){b.innerText=devMode?"ON":"OFF";}
setCoins(getCoins());
}

function applyPieceSize(px){
document.documentElement.style.setProperty("--piece-size",px+"px");
localStorage.setItem("jaichess_piecesize",px);
const slider=document.getElementById("sizeSlider");
if(slider){slider.value=px;}
}

function loadSettings(){
const theme=localStorage.getItem("jaichess_theme")||"dark";
applyTheme(theme);

const snd=localStorage.getItem("jaichess_sound");
soundOn=(snd!=="off");
const sb=document.getElementById("soundToggle");
if(sb){sb.innerText=soundOn?"ON":"OFF";}

const anm=localStorage.getItem("jaichess_anim");
animOn=(anm!=="off");
const ab=document.getElementById("animToggle");
if(ab){ab.innerText=animOn?"ON":"OFF";}

const lh=localStorage.getItem("jaichess_legalhints");
legalHintsOn=(lh!=="off");
const lb=document.getElementById("legalToggle");
if(lb){lb.innerText=legalHintsOn?"ON":"OFF";}

const dv=localStorage.getItem("jaichess_dev");
devMode=(dv==="on");
const db=document.getElementById("devToggle");
if(db){db.innerText=devMode?"ON":"OFF";}

const sz=localStorage.getItem("jaichess_piecesize");
if(sz){applyPieceSize(sz);}
}

/* ===================================================== */
/* FIRST-LAUNCH WELCOME BONUS                            */
/* ===================================================== */

function checkFirstLaunch(){
const p=Profile.get();
if(!p.firstLaunchClaimed){
// show welcome bonus modal
setTimeout(function(){
document.getElementById("welcomeBonusModal").style.display="flex";
},500);
}
}

function claimWelcomeBonus(){
document.getElementById("welcomeBonusModal").style.display="none";
const p=Profile.get();
if(!p.firstLaunchClaimed){
p.firstLaunchClaimed=true;
Profile.addCoins(REWARDS.firstLaunch);
// mark it so it never shows again
try{
const saved=localStorage.getItem(Profile.KEY)||"{}";
const sp=JSON.parse(saved);
sp.firstLaunchClaimed=true;
localStorage.setItem(Profile.KEY,JSON.stringify(sp));
}catch(e){}
setCoins(getCoins());
}
}

function initApp(){
loadSettings();
setCoins(getCoins());
refreshWelcome();
setActiveGameTypeButton();
setActiveDifficultyButton();
updateStatsLine();
if(!getUsername()){
openUsernameModal();
}
// check for first launch bonus
checkFirstLaunch();
}

/* ===================================================== */
/* GAME TYPE (vs Computer / vs Player) + DIFFICULTY      */
/* ===================================================== */

function setActiveGameTypeButton(){
const pvc=document.getElementById("btnPvc");
const pvp=document.getElementById("btnPvp");
if(pvc){pvc.classList.remove("mode-active");}
if(pvp){pvp.classList.remove("mode-active");}
if(gameType==="pvc"&&pvc){pvc.classList.add("mode-active");}
if(gameType==="pvp"&&pvp){pvp.classList.add("mode-active");}
const diffRow=document.getElementById("difficultyRow");
if(diffRow){diffRow.style.display=(gameType==="pvc")?"block":"none";}
}

function setActiveDifficultyButton(){
["btnEasy","btnMedium","btnHard","btnExtreme"].forEach(function(id){
const b=document.getElementById(id);
if(b){b.classList.remove("mode-active");}
});
const map={easy:"btnEasy",medium:"btnMedium",hard:"btnHard",extreme:"btnExtreme"};
const b=document.getElementById(map[aiDifficulty]);
if(b){b.classList.add("mode-active");}
}

function selectDifficulty(diff){
aiDifficulty=diff;
setActiveDifficultyButton();
}

function selectGameType(type){
gameType=type;
setActiveGameTypeButton();

if(type==="pvc"){
player1Name=getUsername()||"You";
player2Name="Computer";
restartGame();
}else{
openPlayerNamesModal();
}
}

function openPlayerNamesModal(){
const a=document.getElementById("p1Input");
const b=document.getElementById("p2Input");
if(a){a.value=player1Name==="Player 1"?"":player1Name;}
if(b){b.value=player2Name==="Player 2"?"":player2Name;}
document.getElementById("playerNamesModal").style.display="flex";
}

function savePlayerNames(){
const a=(document.getElementById("p1Input").value||"").trim();
const b=(document.getElementById("p2Input").value||"").trim();
player1Name=a===""?"Player 1":a;
player2Name=b===""?"Player 2":b;
document.getElementById("playerNamesModal").style.display="none";
restartGame();
}

function turnLabel(){
return currentTurn==="white"?player1Name:player2Name;
}

/* ===================================================== */
/* MODE SELECTION                                        */
/* ===================================================== */

function setActiveModeButton(){

const ids={
classic:"btnClassic",
ability:"btnAbility",
fog:"btnFog",
dsa:"btnDsa"
};

["btnClassic","btnAbility","btnFog","btnDsa"].forEach(function(id){
const b=document.getElementById(id);
if(b){b.classList.remove("mode-active");}
});

const active=document.getElementById(ids[currentMode]);
if(active){active.classList.add("mode-active");}

}

function classicMode(){

currentMode="classic";
restartGame();
setActiveModeButton();
document.getElementById("status").innerHTML="♟️ CLASSIC MODE ACTIVE";

}

function abilityMode(){

currentMode="ability";
restartGame();
setActiveModeButton();
document.getElementById("status").innerHTML="⚡ ABILITY MODE ACTIVE";

}

function fogMode(){

currentMode="fog";
restartGame();
setActiveModeButton();
document.getElementById("status").innerHTML="🌫️ FOG MODE ACTIVE";

}

function dsaMode(){

currentMode="dsa";
restartGame();
setActiveModeButton();
document.getElementById("status").innerHTML="🛣️ DSA MODE ACTIVE";

}

const board=
document.getElementById("board");

let selectedPiece=null;
let currentTurn="white";
let gameOver=false;
let enPassantTarget=null;
let promotionData=null;
let currentMode="classic";
let history=[];

let whiteKingMoved=false;
let blackKingMoved=false;
let whiteRookAMoved=false;
let whiteRookHMoved=false;
let blackRookAMoved=false;
let blackRookHMoved=false;

const whitePieces="♔♕♖♗♘♙";
const blackPieces="♚♛♜♝♞♟";

const pieces=[

["♜","♞","♝","♛","♚","♝","♞","♜"],
["♟","♟","♟","♟","♟","♟","♟","♟"],
["","","","","","","",""],
["","","","","","","",""],
["","","","","","","",""],
["","","","","","","",""],
["♙","♙","♙","♙","♙","♙","♙","♙"],
["♖","♘","♗","♕","♔","♗","♘","♖"]

];

function isPathClear(fromRow,fromCol,toRow,toCol){

let rowStep=
Math.sign(toRow-fromRow);

let colStep=
Math.sign(toCol-fromCol);

let currentRow=
fromRow+rowStep;

let currentCol=
fromCol+colStep;

while(
currentRow!==toRow||
currentCol!==toCol
){

if(pieces[currentRow][currentCol]!==""){
return false;
}

currentRow+=rowStep;
currentCol+=colStep;

}

return true;

}

function isValidPawnMove(piece,fromRow,fromCol,toRow,toCol){

if(piece==="♙"){

if(
toCol===fromCol&&
toRow===fromRow-1&&
pieces[toRow][toCol]===""
){
return true;
}

if(
fromRow===6&&
toCol===fromCol&&
toRow===4&&
pieces[5][fromCol]===""&&
pieces[4][fromCol]===""
){
return true;
}

if(
Math.abs(toCol-fromCol)===1&&
toRow===fromRow-1&&
pieces[toRow][toCol]!==""&&
blackPieces.includes(pieces[toRow][toCol])
){
return true;
}

if(
enPassantTarget!==null&&
Math.abs(toCol-fromCol)===1&&
toRow===fromRow-1&&
toRow===enPassantTarget.row&&
toCol===enPassantTarget.col&&
pieces[toRow][toCol]===""
){
return true;
}

}

if(piece==="♟"){

if(
toCol===fromCol&&
toRow===fromRow+1&&
pieces[toRow][toCol]===""
){
return true;
}

if(
fromRow===1&&
toCol===fromCol&&
toRow===3&&
pieces[2][fromCol]===""&&
pieces[3][fromCol]===""
){
return true;
}

if(
Math.abs(toCol-fromCol)===1&&
toRow===fromRow+1&&
pieces[toRow][toCol]!==""&&
whitePieces.includes(pieces[toRow][toCol])
){
return true;
}

if(
enPassantTarget!==null&&
Math.abs(toCol-fromCol)===1&&
toRow===fromRow+1&&
toRow===enPassantTarget.row&&
toCol===enPassantTarget.col&&
pieces[toRow][toCol]===""
){
return true;
}

}

return false;

}

function isValidKnightMove(fromRow,fromCol,toRow,toCol){

const rowDiff=
Math.abs(toRow-fromRow);

const colDiff=
Math.abs(toCol-fromCol);

if(
(rowDiff===2&&colDiff===1)||
(rowDiff===1&&colDiff===2)
){
return true;
}

return false;

}

function isValidBishopMove(fromRow,fromCol,toRow,toCol){

if(
Math.abs(toRow-fromRow)!==
Math.abs(toCol-fromCol)
){
return false;
}

return isPathClear(
fromRow,
fromCol,
toRow,
toCol
);

}

function isValidRookMove(fromRow,fromCol,toRow,toCol){

if(
fromRow!==toRow&&
fromCol!==toCol
){
return false;
}

return isPathClear(
fromRow,
fromCol,
toRow,
toCol
);

}

function isValidQueenMove(fromRow,fromCol,toRow,toCol){

return(
isValidBishopMove(
fromRow,
fromCol,
toRow,
toCol
)||
isValidRookMove(
fromRow,
fromCol,
toRow,
toCol
)
);

}

function isValidKingMove(fromRow,fromCol,toRow,toCol){

const rowDiff=
Math.abs(toRow-fromRow);

const colDiff=
Math.abs(toCol-fromCol);

if(rowDiff<=1&&colDiff<=1){
return true;
}

return false;

}

function isValidMovePiece(piece,fromRow,fromCol,toRow,toCol){

if(fromRow===toRow&&fromCol===toCol){
return false;
}

if(piece==="♙"||piece==="♟"){

return isValidPawnMove(
piece,
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♘"||piece==="♞"){

return isValidKnightMove(
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♗"||piece==="♝"){

return isValidBishopMove(
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♖"||piece==="♜"){

return isValidRookMove(
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♕"||piece==="♛"){

return isValidQueenMove(
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♔"||piece==="♚"){

return isValidKingMove(
fromRow,
fromCol,
toRow,
toCol
);

}

return false;

}

function pieceAttacksSquare(piece,fromRow,fromCol,toRow,toCol){

if(piece==="♙"){

return(
Math.abs(toCol-fromCol)===1&&
toRow===fromRow-1
);

}

if(piece==="♟"){

return(
Math.abs(toCol-fromCol)===1&&
toRow===fromRow+1
);

}

if(piece==="♘"||piece==="♞"){

return isValidKnightMove(
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♗"||piece==="♝"){

return isValidBishopMove(
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♖"||piece==="♜"){

return isValidRookMove(
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♕"||piece==="♛"){

return isValidQueenMove(
fromRow,
fromCol,
toRow,
toCol
);

}

if(piece==="♔"||piece==="♚"){

return isValidKingMove(
fromRow,
fromCol,
toRow,
toCol
);

}

return false;

}

function isSquareAttackedBy(row,col,attackerColor){

const attackerPieces=
attackerColor==="white"
?whitePieces
:blackPieces;

for(let r=0;r<8;r++){

for(let c=0;c<8;c++){

const p=pieces[r][c];

if(p===""||!attackerPieces.includes(p)){
continue;
}

if(pieceAttacksSquare(p,r,c,row,col)){
return true;
}

}

}

return false;

}

function findKing(color){

const king=
color==="white"
?"♔"
:"♚";

for(let r=0;r<8;r++){

for(let c=0;c<8;c++){

if(pieces[r][c]===king){
return{row:r,col:c};
}

}

}

return null;

}

function isInCheck(color){

const kingPos=
findKing(color);

if(!kingPos){
return false;
}

const attackerColor=
color==="white"
?"black"
:"white";

return isSquareAttackedBy(
kingPos.row,
kingPos.col,
attackerColor
);

}

function moveExposesKing(movingPiece,fromRow,fromCol,toRow,toCol,color){

const isEnPassant=
(movingPiece==="♙"||movingPiece==="♟")&&
enPassantTarget!==null&&
toRow===enPassantTarget.row&&
toCol===enPassantTarget.col&&
pieces[toRow][toCol]==="";

const savedTarget=pieces[toRow][toCol];
pieces[toRow][toCol]=movingPiece;
pieces[fromRow][fromCol]="";

let epRow=-1;
let epCol=-1;
let savedEpPawn="";

if(isEnPassant){

if(movingPiece==="♙"){
epRow=toRow+1;
}else{
epRow=toRow-1;
}

epCol=toCol;
savedEpPawn=pieces[epRow][epCol];
pieces[epRow][epCol]="";

}

const exposed=isInCheck(color);

pieces[fromRow][fromCol]=movingPiece;
pieces[toRow][toCol]=savedTarget;

if(isEnPassant){
pieces[epRow][epCol]=savedEpPawn;
}

return exposed;

}

function hasAnyLegalMove(color){

const myPieces=
color==="white"
?whitePieces
:blackPieces;

for(let fr=0;fr<8;fr++){

for(let fc=0;fc<8;fc++){

const p=pieces[fr][fc];

if(p===""||!myPieces.includes(p)){
continue;
}

for(let tr=0;tr<8;tr++){

for(let tc=0;tc<8;tc++){

const target=pieces[tr][tc];

if(
target!==""&&
myPieces.includes(target)
){
continue;
}

if(!isValidMovePiece(p,fr,fc,tr,tc)){
continue;
}

if(!moveExposesKing(p,fr,fc,tr,tc,color)){
return true;
}

}

}

}

}

return false;

}

/* ---------- DRAW DETECTION HELPERS ---------- */

function isInsufficientMaterial(){
let whiteBishops=0,whiteKnights=0,whiteOther=0;
let blackBishops=0,blackKnights=0,blackOther=0;

for(let r=0;r<8;r++){
for(let c=0;c<8;c++){
const p=pieces[r][c];
if(p===""){continue;}
if(p==="♔"||p==="♚"){continue;}
if(p==="♗"){whiteBishops++;}
else if(p==="♘"){whiteKnights++;}
else if(whitePieces.includes(p)){whiteOther++;}
else if(p==="♝"){blackBishops++;}
else if(p==="♞"){blackKnights++;}
else if(blackPieces.includes(p)){blackOther++;}
}
}

if(whiteOther>0||blackOther>0){return false;}

const whiteMinor=whiteBishops+whiteKnights;
const blackMinor=blackBishops+blackKnights;

// K vs K
if(whiteMinor===0&&blackMinor===0){return true;}
// K+single minor vs K
if(whiteMinor===1&&blackMinor===0){return true;}
if(blackMinor===1&&whiteMinor===0){return true;}

return false;
}

function positionKey(){
let s="";
for(let r=0;r<8;r++){
for(let c=0;c<8;c++){
s+=pieces[r][c]===""?".":pieces[r][c];
}
}
s+="|"+currentTurn;
s+="|"+(whiteKingMoved?1:0)+(blackKingMoved?1:0);
s+=(whiteRookAMoved?1:0)+(whiteRookHMoved?1:0);
s+=(blackRookAMoved?1:0)+(blackRookHMoved?1:0);
s+="|"+(enPassantTarget?(enPassantTarget.row+","+enPassantTarget.col):"-");
return s;
}

function recordPosition(){
const key=positionKey();
positionHistory.push(key);
let count=0;
for(let i=0;i<positionHistory.length;i++){
if(positionHistory[i]===key){count++;}
}
return count;
}

function canCastleKingside(color){

if(color==="white"){

if(whiteKingMoved||whiteRookHMoved){
return false;
}

if(
pieces[7][5]!==""||
pieces[7][6]!==""
){
return false;
}

if(isInCheck("white")){
return false;
}

if(
isSquareAttackedBy(7,5,"black")||
isSquareAttackedBy(7,6,"black")
){
return false;
}

return true;

}

if(blackKingMoved||blackRookHMoved){
return false;
}

if(
pieces[0][5]!==""||
pieces[0][6]!==""
){
return false;
}

if(isInCheck("black")){
return false;
}

if(
isSquareAttackedBy(0,5,"white")||
isSquareAttackedBy(0,6,"white")
){
return false;
}

return true;

}

function canCastleQueenside(color){

if(color==="white"){

if(whiteKingMoved||whiteRookAMoved){
return false;
}

if(
pieces[7][1]!==""||
pieces[7][2]!==""||
pieces[7][3]!==""
){
return false;
}

if(isInCheck("white")){
return false;
}

if(
isSquareAttackedBy(7,2,"black")||
isSquareAttackedBy(7,3,"black")
){
return false;
}

return true;

}

if(blackKingMoved||blackRookAMoved){
return false;
}

if(
pieces[0][1]!==""||
pieces[0][2]!==""||
pieces[0][3]!==""
){
return false;
}

if(isInCheck("black")){
return false;
}

if(
isSquareAttackedBy(0,2,"white")||
isSquareAttackedBy(0,3,"white")
){
return false;
}

return true;

}

function performCastleKingside(color){

if(color==="white"){

pieces[7][4]="";
pieces[7][7]="";
pieces[7][6]="♔";
pieces[7][5]="♖";

whiteKingMoved=true;
whiteRookHMoved=true;

}else{

pieces[0][4]="";
pieces[0][7]="";
pieces[0][6]="♚";
pieces[0][5]="♜";

blackKingMoved=true;
blackRookHMoved=true;

}

}

function performCastleQueenside(color){

if(color==="white"){

pieces[7][4]="";
pieces[7][0]="";
pieces[7][2]="♔";
pieces[7][3]="♖";

whiteKingMoved=true;
whiteRookAMoved=true;

}else{

pieces[0][4]="";
pieces[0][0]="";
pieces[0][2]="♚";
pieces[0][3]="♜";

blackKingMoved=true;
blackRookAMoved=true;

}

}

/* ===================================================== */
/* MOVE LOG + SAN + REPLAY + PGN                         */
/* ===================================================== */

function squareName(row,col){
const files="abcdefgh";
return files[col]+(8-row);
}

function pieceLetterFor(piece){
if(piece==="♘"||piece==="♞"){return "N";}
if(piece==="♗"||piece==="♝"){return "B";}
if(piece==="♖"||piece==="♜"){return "R";}
if(piece==="♕"||piece==="♛"){return "Q";}
if(piece==="♔"||piece==="♚"){return "K";}
return ""; // pawn
}

/* build a simple SAN-style string for the move just made */
function buildSAN(movingPiece,fromRow,fromCol,toRow,toCol,wasCapture,castleType,promoLetter){
if(castleType==="K"){return "O-O";}
if(castleType==="Q"){return "O-O-O";}

const letter=pieceLetterFor(movingPiece);
let san="";

if(letter===""){
// pawn
if(wasCapture){
san="abcdefgh"[fromCol]+"x"+squareName(toRow,toCol);
}else{
san=squareName(toRow,toCol);
}
if(promoLetter){san+="="+promoLetter;}
}else{
san=letter+(wasCapture?"x":"")+squareName(toRow,toCol);
}
return san;
}

function snapshotBoard(){
return pieces.map(r=>r.slice());
}

function logMove(san){
moveLog.push(san);
replaySnapshots.push(snapshotBoard());
replayIndex=-1;
renderMoveLog();
}

function renderMoveLog(){
const box=document.getElementById("moveLog");
if(!box){return;}
let html="";
for(let i=0;i<moveLog.length;i+=2){
const num=(i/2)+1;
const w=moveLog[i]||"";
const b=moveLog[i+1]||"";
html+="<div>"+num+". ";
html+="<span class='ply' onclick='replayTo("+i+")'>"+w+"</span> ";
if(b){html+="<span class='ply' onclick='replayTo("+(i+1)+")'>"+b+"</span>";}
html+="</div>";
}
box.innerHTML=html;
box.scrollTop=box.scrollHeight;
}

/* ---- replay: view-only snapshots, does not alter game state ---- */

function renderSnapshot(snap){
const board2=document.getElementById("board");
board2.innerHTML="";
for(let row=0;row<8;row++){
for(let col=0;col<8;col++){
const square=document.createElement("div");
square.classList.add("square");
square.classList.add((row+col)%2===0?"white":"black");
square.innerText=snap[row][col];
if(whitePieces.includes(snap[row][col])){square.style.color="white";}
if(blackPieces.includes(snap[row][col])){square.style.color="black";}
board2.appendChild(square);
}
}
}

function replayTo(ply){
// ply index into moveLog; snapshot after that ply is replaySnapshots[ply+1]
const snapIdx=ply+1;
if(snapIdx<0||snapIdx>=replaySnapshots.length){return;}
replayIndex=ply;
renderSnapshot(replaySnapshots[snapIdx]);
document.getElementById("status").innerHTML=
"REPLAY — move "+(ply+1)+" of "+moveLog.length;
}

function replayPrev(){
if(moveLog.length===0){return;}
if(replayIndex===-1){replayIndex=moveLog.length-1;}
if(replayIndex>0){replayIndex--;}
else{replayIndex=0;}
replayTo(replayIndex);
}

function replayNext(){
if(moveLog.length===0){return;}
if(replayIndex===-1){return;}
if(replayIndex<moveLog.length-1){replayIndex++;replayTo(replayIndex);}
else{replayLive();}
}

function replayLive(){
replayIndex=-1;
createBoard();
if(!gameOver){
document.getElementById("status").innerHTML="TURN : "+turnLabel().toUpperCase();
}
}

function exportPGN(){
let pgn="";
pgn+='[Event "JaiChess Ultimate"]\n';
pgn+='[Site "JaiChess"]\n';
pgn+='[White "'+player1Name+'"]\n';
pgn+='[Black "'+player2Name+'"]\n';
pgn+='[Result "*"]\n\n';
let body="";
for(let i=0;i<moveLog.length;i+=2){
const num=(i/2)+1;
body+=num+". "+moveLog[i]+" ";
if(moveLog[i+1]){body+=moveLog[i+1]+" ";}
}
pgn+=body.trim()+" *";
document.getElementById("pgnText").value=pgn;
document.getElementById("pgnModal").style.display="flex";
}

function copyPGN(){
const ta=document.getElementById("pgnText");
ta.select();
try{document.execCommand("copy");}catch(e){}
}

/* ===================================================== */
/* GAME STATUS + RESULT MODAL                            */
/* ===================================================== */

function applyMatchResult(resultColorOrDraw){
const vsComputer=(gameType==="pvc");

if(resultColorOrDraw==="draw"){
Profile.recordResult("draw",vsComputer);
const r=REWARDS.draw;
addCoins(r);
lastGameResult={outcome:"draw",winner:null,coinsEarned:r};
return r;
}

const winnerColor=resultColorOrDraw;

if(vsComputer){
if(winnerColor==="white"){
Profile.recordResult("win",true);
const r=REWARDS.humanWin;
addCoins(r);
lastGameResult={outcome:"win",winner:player1Name,coinsEarned:r};
return r;
}else{
Profile.recordResult("loss",true);
lastGameResult={outcome:"loss",winner:player2Name,coinsEarned:0};
return 0;
}
}

if(winnerColor==="white"){
Profile.recordResult("win",false);
const r=REWARDS.humanWin;
addCoins(r);
lastGameResult={outcome:"win",winner:player1Name,coinsEarned:r};
return r;
}else{
Profile.recordResult("loss",false);
lastGameResult={outcome:"loss",winner:player2Name,coinsEarned:0};
return 0;
}
}

function updateStatsLine(){
const el=document.getElementById("statsLine");
if(!el){return;}
const p=Profile.get();
el.innerText=
"W "+p.wins+" · L "+p.losses+" · D "+p.draws+
"  |  AI: "+p.aiWins+"-"+p.aiLosses;
}

/* ===================================================== */
/* GAME RESULT MODAL (LAUNCH POLISH)                     */
/* ===================================================== */

function showResultModal(){
if(!lastGameResult){return;}
const result=lastGameResult;
const modal=document.getElementById("resultModal");
if(!modal){return;}

const iconEl=document.getElementById("resultIcon");
const titleEl=document.getElementById("resultTitle");
const bodyEl=document.getElementById("resultBody");

if(result.outcome==="win"){
iconEl.innerText="♟️";
titleEl.innerText="VICTORY";
bodyEl.innerHTML=
"Winner: <strong>"+result.winner+"</strong><br>"+
"Coins Earned: <strong>+"+result.coinsEarned+" 🪙</strong>";
}else if(result.outcome==="loss"){
iconEl.innerText="💀";
titleEl.innerText="DEFEAT";
bodyEl.innerHTML=
"Better luck next match.<br>"+
"<em>"+result.winner+" was victorious.</em>";
}else if(result.outcome==="draw"){
iconEl.innerText="🤝";
titleEl.innerText="DRAW";
bodyEl.innerHTML=
"A balanced battle.<br>"+
"<strong>+"+result.coinsEarned+" 🪙</strong>";
}

modal.style.display="flex";
}

function resultPlayAgain(){
document.getElementById("resultModal").style.display="none";
restartGame();
}

function resultReplay(){
document.getElementById("resultModal").style.display="none";
replayLive();
}

function resultMainMenu(){
document.getElementById("resultModal").style.display="none";
// reset to game type selection
gameType="pvp";
setActiveGameTypeButton();
restartGame();
}

function checkGameStatus(){

const inCheck=isInCheck(currentTurn);
const hasLegal=hasAnyLegalMove(currentTurn);

if(inCheck&&!hasLegal){
gameOver=true;
const winnerColor=currentTurn==="white"?"black":"white";
const winnerName=winnerColor==="white"?player1Name:player2Name;
// append checkmate mark to last logged move
if(moveLog.length>0){moveLog[moveLog.length-1]+="#";renderMoveLog();}
const reward=applyMatchResult(winnerColor);
let msg="CHECKMATE — "+winnerName+" WINS!";
if(reward>0){msg+=" (+"+reward+" 🪙)";}
document.getElementById("status").innerHTML=msg;
updateStatsLine();
showResultModal();
return;
}

if(!inCheck&&!hasLegal){
gameOver=true;
const r=applyMatchResult("draw");
document.getElementById("status").innerHTML=
"STALEMATE — DRAW!"+(r>0?" (+"+r+" 🪙)":"");
updateStatsLine();
showResultModal();
return;
}

if(halfMoveCounter>=100){
gameOver=true;
const r=applyMatchResult("draw");
document.getElementById("status").innerHTML=
"DRAW — FIFTY MOVE RULE"+(r>0?" (+"+r+" 🪙)":"");
updateStatsLine();
showResultModal();
return;
}

if(isInsufficientMaterial()){
gameOver=true;
const r=applyMatchResult("draw");
document.getElementById("status").innerHTML=
"DRAW — INSUFFICIENT MATERIAL"+(r>0?" (+"+r+" 🪙)":"");
updateStatsLine();
showResultModal();
return;
}

if(threefoldReached){
gameOver=true;
const r=applyMatchResult("draw");
document.getElementById("status").innerHTML=
"DRAW — THREEFOLD REPETITION"+(r>0?" (+"+r+" 🪙)":"");
updateStatsLine();
showResultModal();
return;
}

if(inCheck){
if(moveLog.length>0){moveLog[moveLog.length-1]+="+";renderMoveLog();}
document.getElementById("status").innerHTML=
"CHECK — "+turnLabel()+" IS IN CHECK!";
}

}

function saveState(){
history.push({
pieces:pieces.map(r=>r.slice()),
currentTurn:currentTurn,
enPassantTarget:enPassantTarget?{row:enPassantTarget.row,col:enPassantTarget.col}:null,
whiteKingMoved:whiteKingMoved,
blackKingMoved:blackKingMoved,
whiteRookAMoved:whiteRookAMoved,
whiteRookHMoved:whiteRookHMoved,
blackRookAMoved:blackRookAMoved,
blackRookHMoved:blackRookHMoved,
gameOver:gameOver,
halfMoveCounter:halfMoveCounter,
positionHistory:positionHistory.slice(),
moveLog:moveLog.slice(),
replaySnapshots:replaySnapshots.map(s=>s.map(r=>r.slice()))
});
}

function undo(){
if(promotionData!==null){return;}
if(history.length===0){return;}

const prev=history.pop();

for(let r=0;r<8;r++){
for(let c=0;c<8;c++){
pieces[r][c]=prev.pieces[r][c];
}
}

currentTurn=prev.currentTurn;
enPassantTarget=prev.enPassantTarget;
whiteKingMoved=prev.whiteKingMoved;
blackKingMoved=prev.blackKingMoved;
whiteRookAMoved=prev.whiteRookAMoved;
whiteRookHMoved=prev.whiteRookHMoved;
blackRookAMoved=prev.blackRookAMoved;
blackRookHMoved=prev.blackRookHMoved;
gameOver=prev.gameOver;
halfMoveCounter=prev.halfMoveCounter||0;
positionHistory=prev.positionHistory?prev.positionHistory.slice():[];
moveLog=prev.moveLog?prev.moveLog.slice():[];
replaySnapshots=prev.replaySnapshots?prev.replaySnapshots.map(s=>s.map(r=>r.slice())):[snapshotBoard()];
threefoldReached=false;
replayIndex=-1;

selectedPiece=null;
renderMoveLog();
createBoard();
}

function restartGame(){
const start=[
["♜","♞","♝","♛","♚","♝","♞","♜"],
["♟","♟","♟","♟","♟","♟","♟","♟"],
["","","","","","","",""],
["","","","","","","",""],
["","","","","","","",""],
["","","","","","","",""],
["♙","♙","♙","♙","♙","♙","♙","♙"],
["♖","♘","♗","♕","♔","♗","♘","♖"]
];

for(let r=0;r<8;r++){
for(let c=0;c<8;c++){
pieces[r][c]=start[r][c];
}
}

currentTurn="white";
selectedPiece=null;
gameOver=false;
history=[];
promotionData=null;
enPassantTarget=null;

whiteKingMoved=false;
blackKingMoved=false;
whiteRookAMoved=false;
whiteRookHMoved=false;
blackRookAMoved=false;
blackRookHMoved=false;

halfMoveCounter=0;
positionHistory=[];
threefoldReached=false;

moveLog=[];
replayIndex=-1;
replaySnapshots=[snapshotBoard()];

lastGameResult=null;

document.getElementById("promotionBox").style.display="none";

renderMoveLog();
createBoard();
document.getElementById("status").innerHTML="";
}

function showHint(){
if(gameOver){return;}
if(promotionData!==null){return;}
if(replayIndex!==-1){replayLive();}

if(getCoins()<HINT_COST){
document.getElementById("status").innerHTML="Not enough coins.";
return;
}

const myPieces=currentTurn==="white"?whitePieces:blackPieces;
let hint=null;

for(let fr=0;fr<8&&hint===null;fr++){
for(let fc=0;fc<8&&hint===null;fc++){
const p=pieces[fr][fc];
if(p===""||!myPieces.includes(p)){continue;}
for(let tr=0;tr<8&&hint===null;tr++){
for(let tc=0;tc<8&&hint===null;tc++){
const target=pieces[tr][tc];
if(target!==""&&myPieces.includes(target)){continue;}
if(!isValidMovePiece(p,fr,fc,tr,tc)){continue;}
if(moveExposesKing(p,fr,fc,tr,tc,currentTurn)){continue;}
hint={fr:fr,fc:fc,tr:tr,tc:tc};
}
}
}
}

if(hint===null){
document.getElementById("status").innerHTML="NO LEGAL MOVES FOUND";
return;
}

addCoins(-HINT_COST);
createBoard();

const squares=board.children;
const fromIndex=hint.fr*8+hint.fc;
const toIndex=hint.tr*8+hint.tc;
squares[fromIndex].style.outline="4px solid cyan";
squares[toIndex].style.outline="4px solid yellow";
}

/* ---------- DRAW BY AGREEMENT ---------- */

function offerDraw(){
if(gameOver){return;}
if(gameType==="pvc"){
document.getElementById("status").innerHTML="Computer declines the draw.";
return;
}
const offerer=turnLabel();
const other=currentTurn==="white"?player2Name:player1Name;
document.getElementById("drawOfferText").innerHTML=
offerer+" offers a draw.<br>"+other+", do you accept?";
document.getElementById("drawOfferModal").style.display="flex";
}

function respondDraw(accepted){
document.getElementById("drawOfferModal").style.display="none";
if(accepted){
gameOver=true;
const r=applyMatchResult("draw");
document.getElementById("status").innerHTML="DRAW — AGREEMENT"+(r>0?" (+"+r+" 🪙)":"");
updateStatsLine();
showResultModal();
}else{
document.getElementById("status").innerHTML="Draw declined. "+turnLabel()+" to move.";
}
}

/* ===================================================== */
/* AI — difficulty-aware (Easy / Medium / Hard / Extreme) */
/* ===================================================== */

function collectLegalMoves(color){
const myPieces=color==="white"?whitePieces:blackPieces;
const moves=[];
for(let fr=0;fr<8;fr++){
for(let fc=0;fc<8;fc++){
const p=pieces[fr][fc];
if(p===""||!myPieces.includes(p)){continue;}
for(let tr=0;tr<8;tr++){
for(let tc=0;tc<8;tc++){
const target=pieces[tr][tc];
if(target!==""&&myPieces.includes(target)){continue;}
if(!isValidMovePiece(p,fr,fc,tr,tc)){continue;}
if(moveExposesKing(p,fr,fc,tr,tc,color)){continue;}
moves.push({p:p,fr:fr,fc:fc,tr:tr,tc:tc});
}
}
}
}
return moves;
}

const PIECE_VALUE={
"♙":1,"♟":1,
"♘":3,"♞":3,
"♗":3,"♝":3,
"♖":5,"♜":5,
"♕":9,"♛":9,
"♔":1000,"♚":1000
};

function evaluateBoardForBlack(){
// positive = good for black (the AI)
let score=0;
for(let r=0;r<8;r++){
for(let c=0;c<8;c++){
const p=pieces[r][c];
if(p===""){continue;}
const v=PIECE_VALUE[p]||0;
if(blackPieces.includes(p)){score+=v;}
else{score-=v;}
}
}
return score;
}

/* score a candidate move by simulating it (1-ply, captures-aware) */
function scoreMove(m){
const saved=pieces[m.tr][m.tc];
const from=pieces[m.fr][m.fc];
pieces[m.tr][m.tc]=from;
pieces[m.fr][m.fc]="";
let s=evaluateBoardForBlack();
// penalty if the destination is attacked by white after the move (hangs piece)
if(isSquareAttackedBy(m.tr,m.tc,"white")){
s-=(PIECE_VALUE[from]||0)*0.8;
}
pieces[m.fr][m.fc]=from;
pieces[m.tr][m.tc]=saved;
return s;
}

/* apply a move on the board, return undo info (no validation, AI-internal) */
function applyMoveRaw(m){
const captured=pieces[m.tr][m.tc];
const moved=pieces[m.fr][m.fc];
pieces[m.fr][m.fc]="";
let placed=moved;
// auto-queen for search purposes
if(moved==="♟"&&m.tr===7){placed="♛";}
if(moved==="♙"&&m.tr===0){placed="♕";}
pieces[m.tr][m.tc]=placed;
return {fr:m.fr,fc:m.fc,tr:m.tr,tc:m.tc,moved:moved,captured:captured};
}

function undoMoveRaw(u){
pieces[u.fr][u.fc]=u.moved;
pieces[u.tr][u.tc]=u.captured;
}

/* minimax with alpha-beta. depth in plies. maximizing = black (the AI). */
function minimax(depth,alpha,beta,maximizing){
if(depth===0){
return evaluateBoardForBlack();
}

const color=maximizing?"black":"white";
const moves=collectLegalMoves(color);

if(moves.length===0){
// no moves: checkmate or stalemate
if(isInCheck(color)){
return maximizing?-100000+depth:100000-depth;
}
return 0; // stalemate ~ neutral
}

if(maximizing){
let best=-Infinity;
for(const m of moves){
const u=applyMoveRaw(m);
const val=minimax(depth-1,alpha,beta,false);
undoMoveRaw(u);
if(val>best){best=val;}
if(best>alpha){alpha=best;}
if(beta<=alpha){break;}
}
return best;
}else{
let best=Infinity;
for(const m of moves){
const u=applyMoveRaw(m);
const val=minimax(depth-1,alpha,beta,true);
undoMoveRaw(u);
if(val<best){best=val;}
if(best<beta){beta=best;}
if(beta<=alpha){break;}
}
return best;
}
}

function pickAIMove(moves){
if(aiDifficulty==="easy"){
// fully random
return moves[Math.floor(Math.random()*moves.length)];
}

if(aiDifficulty==="extreme"){
// 2-ply alpha-beta: for each of our moves, opponent replies best
let best=null;
let bestVal=-Infinity;
const shuffled=moves.slice().sort(()=>Math.random()-0.5); // randomize ties
for(const m of shuffled){
const u=applyMoveRaw(m);
// after our move it's white's turn (minimizing), search 1 more ply
const val=minimax(2,-Infinity,Infinity,false);
undoMoveRaw(u);
if(val>bestVal){bestVal=val;best=m;}
}
return best||moves[0];
}

// medium + hard: score moves (1-ply)
const scored=moves.map(m=>({m:m,s:scoreMove(m)}));
scored.sort((a,b)=>b.s-a.s);

if(aiDifficulty==="hard"){
// best move; tie-break randomly among equal-best
const best=scored[0].s;
const top=scored.filter(x=>x.s===best);
return top[Math.floor(Math.random()*top.length)].m;
}

// medium: pick from top third, weighted toward better
const cut=Math.max(1,Math.floor(scored.length/3));
const pool=scored.slice(0,cut);
return pool[Math.floor(Math.random()*pool.length)].m;
}

function computerMove(){
if(gameOver){return;}
if(currentTurn!=="black"){return;}

const moves=collectLegalMoves("black");
if(moves.length===0){return;}

const m=pickAIMove(moves);

saveState();

const movingPiece=m.p;
const fromRow=m.fr;
const fromCol=m.fc;
const row=m.tr;
const col=m.tc;
const targetPiece=pieces[row][col];

const isEnPassantCapture=
(movingPiece==="♟")&&
enPassantTarget!==null&&
row===enPassantTarget.row&&
col===enPassantTarget.col&&
targetPiece==="";

const isCapture=(targetPiece!=="")||isEnPassantCapture;
const isPawn=(movingPiece==="♟");

pieces[fromRow][fromCol]="";
pieces[row][col]=movingPiece;

if(isEnPassantCapture){pieces[row-1][col]="";}

enPassantTarget=null;

if(movingPiece==="♟"&&fromRow===1&&row===3){
enPassantTarget={row:2,col:fromCol};
}

if(movingPiece==="♚"){blackKingMoved=true;}
if(movingPiece==="♜"&&fromRow===0&&fromCol===0){blackRookAMoved=true;}
if(movingPiece==="♜"&&fromRow===0&&fromCol===7){blackRookHMoved=true;}

let promo="";
if(movingPiece==="♟"&&row===7){
pieces[row][col]="♛";
promo="Q";
}

if(isPawn||isCapture){halfMoveCounter=0;}else{halfMoveCounter++;}

logMove(buildSAN(movingPiece,fromRow,fromCol,row,col,isCapture,null,promo));

if(isCapture){playCaptureSound();}else{playMoveSound();}

currentTurn="white";
selectedPiece=null;

const count=recordPosition();
if(count>=3){threefoldReached=true;}

createBoard();
checkGameStatus();
}

function maybeComputerTurn(){
if(gameType==="pvc"&&!gameOver&&currentTurn==="black"&&promotionData===null){
setTimeout(computerMove,350);
}
}

/* ===================================================== */
/* HUMAN INPUT                                           */
/* ===================================================== */

function handleSquareClick(row,col){

if(gameOver){return;}
if(replayIndex!==-1){replayLive();}
if(gameType==="pvc"&&currentTurn==="black"){return;}

if(currentMode==="ability"){
// future special abilities logic
}
if(currentMode==="fog"){
// future visibility logic
}
if(currentMode==="dsa"){
// future algorithm logic
}

const clickedPiece=pieces[row][col];

if(selectedPiece===null){
if(clickedPiece===""){return;}
const isOwn=
(currentTurn==="white"&&whitePieces.includes(clickedPiece))||
(currentTurn==="black"&&blackPieces.includes(clickedPiece));
if(!isOwn){return;}
selectedPiece={row,col};
createBoard();
return;
}

const fromRow=selectedPiece.row;
const fromCol=selectedPiece.col;
const movingPiece=pieces[fromRow][fromCol];
const targetPiece=pieces[row][col];

const movingIsWhite=whitePieces.includes(movingPiece);
const targetIsWhite=targetPiece!==""&&whitePieces.includes(targetPiece);
const targetIsBlack=targetPiece!==""&&blackPieces.includes(targetPiece);

if((movingIsWhite&&targetIsWhite)||(!movingIsWhite&&targetIsBlack)){
selectedPiece={row,col};
createBoard();
return;
}

if((movingPiece==="♔"||movingPiece==="♚")&&fromCol===4){

const color=movingPiece==="♔"?"white":"black";
const kingRow=color==="white"?7:0;

if(fromRow===kingRow&&row===kingRow&&col===6&&canCastleKingside(color)){
saveState();
performCastleKingside(color);
halfMoveCounter++;
logMove(buildSAN(movingPiece,fromRow,fromCol,row,col,false,"K",""));
playMoveSound();
currentTurn=currentTurn==="white"?"black":"white";
selectedPiece=null;
enPassantTarget=null;
const c1=recordPosition();
if(c1>=3){threefoldReached=true;}
createBoard();
checkGameStatus();
maybeComputerTurn();
return;
}

if(fromRow===kingRow&&row===kingRow&&col===2&&canCastleQueenside(color)){
saveState();
performCastleQueenside(color);
halfMoveCounter++;
logMove(buildSAN(movingPiece,fromRow,fromCol,row,col,false,"Q",""));
playMoveSound();
currentTurn=currentTurn==="white"?"black":"white";
selectedPiece=null;
enPassantTarget=null;
const c2=recordPosition();
if(c2>=3){threefoldReached=true;}
createBoard();
checkGameStatus();
maybeComputerTurn();
return;
}

}

if(!isValidMovePiece(movingPiece,fromRow,fromCol,row,col)){
selectedPiece=null;
createBoard();
return;
}

if(moveExposesKing(movingPiece,fromRow,fromCol,row,col,currentTurn)){
selectedPiece=null;
createBoard();
return;
}

saveState();

const isEnPassantCapture=
(movingPiece==="♙"||movingPiece==="♟")&&
enPassantTarget!==null&&
row===enPassantTarget.row&&
col===enPassantTarget.col&&
targetPiece==="";

const isCapture=(targetPiece!=="")||isEnPassantCapture;
const isPawn=(movingPiece==="♙"||movingPiece==="♟");

pieces[fromRow][fromCol]="";
pieces[row][col]=movingPiece;

if(isEnPassantCapture){
if(movingPiece==="♙"){pieces[row+1][col]="";}else{pieces[row-1][col]="";}
}

enPassantTarget=null;

if(movingPiece==="♙"&&fromRow===6&&row===4){enPassantTarget={row:5,col:fromCol};}
if(movingPiece==="♟"&&fromRow===1&&row===3){enPassantTarget={row:2,col:fromCol};}

if(movingPiece==="♔"){whiteKingMoved=true;}
if(movingPiece==="♚"){blackKingMoved=true;}
if(movingPiece==="♖"&&fromRow===7&&fromCol===0){whiteRookAMoved=true;}
if(movingPiece==="♖"&&fromRow===7&&fromCol===7){whiteRookHMoved=true;}
if(movingPiece==="♜"&&fromRow===0&&fromCol===0){blackRookAMoved=true;}
if(movingPiece==="♜"&&fromRow===0&&fromCol===7){blackRookHMoved=true;}

if(isPawn||isCapture){halfMoveCounter=0;}else{halfMoveCounter++;}

// promotion: store pending SAN context, finish in promotePawn
if(movingPiece==="♙"&&row===0){
pendingPromoSAN={mp:movingPiece,fr:fromRow,fc:fromCol,tr:row,tc:col,cap:isCapture};
selectedPiece=null;
createBoard();
showPromotionButtons("white",row,col);
return;
}

if(movingPiece==="♟"&&row===7){
pendingPromoSAN={mp:movingPiece,fr:fromRow,fc:fromCol,tr:row,tc:col,cap:isCapture};
selectedPiece=null;
createBoard();
showPromotionButtons("black",row,col);
return;
}

logMove(buildSAN(movingPiece,fromRow,fromCol,row,col,isCapture,null,""));

if(isCapture){playCaptureSound();}else{playMoveSound();}

currentTurn=currentTurn==="white"?"black":"white";
selectedPiece=null;

const cnt=recordPosition();
if(cnt>=3){threefoldReached=true;}

createBoard();
checkGameStatus();
maybeComputerTurn();
}

let pendingPromoSAN=null;

function showPromotionButtons(color,row,col){
if(promotionData!==null){return;}
promotionData={color:color,row:row,col:col};
document.getElementById("promotionBox").style.display="flex";
}

function promotePawn(choice){
if(promotionData===null){return;}

const color=promotionData.color;
const row=promotionData.row;
const col=promotionData.col;

let piece="";
if(color==="white"){
if(choice==="Q"){piece="♕";}
if(choice==="R"){piece="♖";}
if(choice==="B"){piece="♗";}
if(choice==="N"){piece="♘";}
}else{
if(choice==="Q"){piece="♛";}
if(choice==="R"){piece="♜";}
if(choice==="B"){piece="♝";}
if(choice==="N"){piece="♞";}
}

if(piece===""){return;}

pieces[row][col]=piece;
document.getElementById("promotionBox").style.display="none";
promotionData=null;
halfMoveCounter=0;

// log the promotion move now that we know the piece
if(pendingPromoSAN){
const ps=pendingPromoSAN;
logMove(buildSAN("♙",ps.fr,ps.fc,ps.tr,ps.tc,ps.cap,null,choice));
if(ps.cap){playCaptureSound();}else{playMoveSound();}
pendingPromoSAN=null;
}

currentTurn=currentTurn==="white"?"black":"white";

createBoard();

const cnt=recordPosition();
if(cnt>=3){threefoldReached=true;}

checkGameStatus();
maybeComputerTurn();
}

/* ===================================================== */
/* BOARD RENDER (with legal-move highlighting)           */
/* ===================================================== */

function legalTargetsFor(row,col){
const piece=pieces[row][col];
const targets=[];
if(piece===""){return targets;}
const isOwn=
(currentTurn==="white"&&whitePieces.includes(piece))||
(currentTurn==="black"&&blackPieces.includes(piece));
if(!isOwn){return targets;}

const myPieces=currentTurn==="white"?whitePieces:blackPieces;

for(let tr=0;tr<8;tr++){
for(let tc=0;tc<8;tc++){
const target=pieces[tr][tc];
if(target!==""&&myPieces.includes(target)){continue;}
if(!isValidMovePiece(piece,row,col,tr,tc)){continue;}
if(moveExposesKing(piece,row,col,tr,tc,currentTurn)){continue;}
targets.push({r:tr,c:tc,capture:target!==""});
}
}

// castling targets
if((piece==="♔"||piece==="♚")&&col===4){
const color=currentTurn;
const kingRow=color==="white"?7:0;
if(row===kingRow){
if(canCastleKingside(color)){targets.push({r:kingRow,c:6,capture:false});}
if(canCastleQueenside(color)){targets.push({r:kingRow,c:2,capture:false});}
}
}

return targets;
}

function createBoard(){

board.innerHTML="";

if(!gameOver&&replayIndex===-1){
document.getElementById("status").innerHTML="TURN : "+turnLabel().toUpperCase();
}

const inCheck=isInCheck(currentTurn);
const kingPos=inCheck?findKing(currentTurn):null;

// compute legal highlight targets for the selected piece
let targets=[];
if(legalHintsOn&&selectedPiece){
targets=legalTargetsFor(selectedPiece.row,selectedPiece.col);
}

for(let row=0;row<8;row++){
for(let col=0;col<8;col++){

const square=document.createElement("div");
square.classList.add("square");
square.classList.add((row+col)%2===0?"white":"black");
square.innerText=pieces[row][col];

if(whitePieces.includes(pieces[row][col])){square.style.color="white";}
if(blackPieces.includes(pieces[row][col])){square.style.color="black";}

if(selectedPiece&&selectedPiece.row===row&&selectedPiece.col===col){
square.classList.add("hl-selected");
}

// legal move / capture dots
const t=targets.find(x=>x.r===row&&x.c===col);
if(t){
if(t.capture){square.classList.add("hl-capture");}
else{square.classList.add("hl-move");}
}

if(kingPos&&kingPos.row===row&&kingPos.col===col){
square.style.background="rgba(255,0,0,0.75)";
}

square.addEventListener("click",()=>{handleSquareClick(row,col);});

board.appendChild(square);
}
}

}

createBoard();
setActiveModeButton();
initApp();