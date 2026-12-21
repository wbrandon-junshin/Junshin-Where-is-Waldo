import {
    initializeApp
}
from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
    getDatabase,
    ref,
    set,
    update,
    get,
    onValue,
    runTransaction,
    push,
    serverTimestamp
}
from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import {
    firebaseConfig
}
from "./firebase-config.js";

const app = initializeApp(firebaseConfig),
    db = getDatabase(app),
    root = "waldo_classroom";
const R = p => ref(db, `${root}/${p}`);

const teams = [
    { id: "red", name: "Red Team", color: "#ef4444" },
    { id: "blue", name: "Blue Team", color: "#3b82f6" },
    { id: "green", name: "Green Team", color: "#22c55e" },
    { id: "yellow", name: "Yellow Team", color: "#f59e0b" }
];

const images = {
    scene_01: "Waldo01.png",
    scene_02: "Waldo02.png",
    scene_03: "Waldo03.png",
    scene_04: "Waldo04.png",
    scene_05: "Waldo05.png",
    scene_06: "Waldo06.png"
};

const targetZones = {
    scene_01: { cx: 77.8809, cy: 17.7091, rx: 2.0508, ry: 3.2447 },
    scene_02: { cx: 38.9893, cy: 36.4347, rx: 2.8076, ry: 4.2220 },
    scene_03: { cx: 38.0127, cy: 68.4519, rx: 2.8076, ry: 4.3393 },
    scene_04: { cx: 83.2275, cy: 76.1532, rx: 2.9053, ry: 4.5348 },
    scene_05: { cx: 90.2832, cy: 28.7725, rx: 3.1738, ry: 5.1603 },
    scene_06: { cx: 37.2314, cy: 50.1173, rx: 2.5635, ry: 3.9093 }
};

const $ = id => document.getElementById(id),
    role = document.body.dataset.role;

let state = {},
    tie = null,
    scores = {},
    submissions = {},
    players = {},
    teamNames = {},
    myTeam = null,
    playerName = "",
    playerId = localStorage.getItem("waldoPlayerId") || crypto.randomUUID(),
    pendingPin = null,
    timerHandle = null,
    lastResultKey = null;

// Pinch-to-zoom & Pan state for student map
let mapScale = 1;
let mapTx = 0;
let mapTy = 0;
const MIN_SCALE = 1;
const MAX_SCALE = 5;
let activePointers = new Map();
let lastPinchDist = null;
let lastPinchMid = null;
let lastPanPoint = null;
let gestureMoved = false;
let isFullscreenActive = false;

localStorage.setItem("waldoPlayerId", playerId);

const teamName = id => teamNames[id] || teams.find(t => t.id === id)?.name || id;
const show = (id, on = true) => $(id)?.classList.toggle("open", on);
const escapeHtml = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

function sceneUrl(id) { return images[id] || images.scene_01; }

function pinHTML(x, y, color, label = "") {
    return `<div class="pin" title="${escapeHtml(label)}" style="left:${x}%;top:${y}%;background:${color}"></div>`;
}

function scoreboard(target = "scoreboard") {
    if (!$(target)) return;
    $(target).innerHTML = teams.map(t => `
        <div class="team" style="--team:${t.color}">
            <span>${escapeHtml(teamName(t.id))}</span>
            <strong class="score">${scores[t.id] || 0}</strong>
        </div>
    `).join("");
}

function countdown(deadline, el) {
    if (timerHandle) clearInterval(timerHandle);
    const tick = () => {
        if (!$(el)) return;
        const n = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        $(el).textContent = n ? `${n}s remaining` : "Time's up";
    };
    tick();
    timerHandle = setInterval(tick, 250);
}

function listen() {
    onValue(R("state"), s => { state = s.val() || {}; renderAll(); });
    onValue(R("scores"), s => { scores = s.val() || {}; renderAll(); });
    onValue(R("submissions"), s => { submissions = s.val() || {}; renderAll(); });
    onValue(R("players"), s => { players = s.val() || {}; renderAll(); });
    onValue(R("teamNames"), s => { teamNames = s.val() || {}; renderAll(); });
    onValue(R("tiebreaker"), s => { tie = s.val() || null; renderAll(); });
}

function renderAll() {
    if (role === "display") renderDisplay();
    if (role === "student") renderStudent();
    if (role === "teacher") renderTeacher();
}

function applyResultVignette(modalEl, outcome) {
    if (!modalEl) return;
    modalEl.classList.remove("result-win", "result-lose");
    if (outcome === "win") modalEl.classList.add("result-win");
    if (outcome === "lose") modalEl.classList.add("result-lose");
}

function renderDisplay() {
    show("qrSplashModal", state.qrSplashOpen !== false);
    scoreboard();
    if ($("phaseLabel")) $("phaseLabel").textContent = (state.phase || "idle").toUpperCase();
    if ($("roundLabel")) $("roundLabel").textContent = state.roundId ? `Round ${state.roundNumber || 1}` : "Waiting for round";
    if ($("scene")) $("scene").src = sceneUrl(state.imageId);
    if ($("progress")) $("progress").textContent = `${Object.keys(submissions).length} / 4`;
    if ($("activity")) $("activity").textContent = state.phase === "revealed"
        ? (state.noWinner ? "No team found Waldo inside the target circle." : "All answers revealed.")
        : `${Object.keys(submissions).length} teams have submitted.`;
    if ($("timer")) {
        if (state.deadline && state.phase === "playing") {
            countdown(state.deadline, "timer");
        } else {
            if (timerHandle) {
                clearInterval(timerHandle);
                timerHandle = null;
            }
            $("timer").textContent =
                state.phase === "paused" ? "Paused" :
                state.phase === "revealed" ? "Timer stopped" :
                state.phase === "stopped" ? "Time stopped" :
                state.phase || "Waiting";
        }
    }
    if ($("publicPins")) {
        $("publicPins").innerHTML = state.phase === "revealed"
            ? teams.filter(t => submissions[t.id]).map(t => pinHTML(submissions[t.id].x, submissions[t.id].y, t.color, teamName(t.id))).join("")
            : "";
    }
    if ($("answerMarker")) {
        $("answerMarker").innerHTML = state.phase === "revealed" && state.publicAnswer
            ? `<div class="marker" style="left:${state.publicAnswer.x}%;top:${state.publicAnswer.y}%"></div>`
            : "";
    }
    if ($("battleModal")) {
        $("battleModal").classList.toggle("open", !!tie && ["preparing", "rsp"].includes(tie.phase));
    }
    if (tie) {
        if ($("battleTeams")) $("battleTeams").textContent = tie.teams.map(teamName).join(" vs ");
        if ($("readyList")) $("readyList").textContent = tie.phase === "preparing"
            ? tie.teams.map(id => `${teamName(id)} — ${tie.readiness?.[id] ? "Ready" : "Waiting"}`).join(" · ")
            : `Rock, Paper, Scissors · ${tie.phase}`;
    }
    if ($("tieReadiness")) {
        $("tieReadiness").textContent = tie?.phase === "preparing"
            ? `Battle readiness: ${tie.teams.map(id => teamName(id) + (tie.readiness?.[id] ? " ✓" : " …")).join(" | ")}`
            : "";
    }
    if ($("tieChoices")) {
        $("tieChoices").textContent = tie?.phase === "complete"
            ? `Tie-breaker winner: ${teamName(tie.winner)}`
            : "";
    }
}

function renderStudentTeamButtons() {
    const container = $("teamChoices");
    if (!container) return;
    container.innerHTML = teams.map(t => {
        const selected = myTeam === t.id;
        return `<button class="secondary team-choice-btn${selected ? " selected-team" : ""}" data-team="${t.id}" style="border-color:${t.color};--team:${t.color}">${escapeHtml(teamName(t.id))}</button>`;
    }).join("");
    container.querySelectorAll("[data-team]").forEach(b => {
        b.onclick = () => {
            myTeam = b.dataset.team;
            renderStudentTeamButtons();
            $("joinBtn").disabled = !$("playerName").value.trim();
        };
    });
}

function clampMapTransform() {
    const map = $("studentMap");
    const inner = $("studentMapInner");
    if (!map || !inner) return;
    const rect = map.getBoundingClientRect();
    const baseW = inner.offsetWidth || rect.width;
    const baseH = inner.offsetHeight || rect.height;
    const scaledW = baseW * mapScale;
    const scaledH = baseH * mapScale;
    const maxX = Math.max(0, (scaledW - rect.width) / 2);
    const maxY = Math.max(0, (scaledH - rect.height) / 2);
    mapTx = Math.max(-maxX, Math.min(maxX, mapTx));
    mapTy = Math.max(-maxY, Math.min(maxY, mapTy));
}

function applyMapTransform() {
    const inner = $("studentMapInner");
    if (!inner) return;
    clampMapTransform();
    inner.style.transform = `translate(${mapTx}px, ${mapTy}px) scale(${mapScale})`;
}

function resetMapZoom() {
    mapScale = 1;
    mapTx = 0;
    mapTy = 0;
    applyMapTransform();
}

function setStudentFullscreen(on) {
    const wrap = $("studentMapWrap");
    const fsBtn = $("fullscreenBtn");
    const exitBtn = $("exitFullscreenBtn");
    if (!wrap) return;
    isFullscreenActive = on;
    wrap.classList.toggle("pseudo-fullscreen", on);
    document.body.classList.toggle("student-fs-open", on);
    if (fsBtn) fsBtn.classList.toggle("hidden", on);
    if (exitBtn) exitBtn.classList.toggle("hidden", !on);
    // Reset zoom when toggling fullscreen so the image starts cleanly fitted
    resetMapZoom();
}

function initStudentTouchControls() {
    const map = $("studentMap");
    const inner = $("studentMapInner");
    if (!map || !inner) return;

    const getDist = (p1, p2) => Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
    const getMid = (p1, p2) => ({ x: (p1.clientX + p2.clientX) / 2, y: (p1.clientY + p2.clientY) / 2 });

    map.addEventListener("pointerdown", e => {
        activePointers.set(e.pointerId, e);
        if (activePointers.size === 1) {
            lastPanPoint = { x: e.clientX, y: e.clientY };
            gestureMoved = false;
        } else if (activePointers.size === 2) {
            const pts = Array.from(activePointers.values());
            lastPinchDist = getDist(pts[0], pts[1]);
            lastPinchMid = getMid(pts[0], pts[1]);
            gestureMoved = true;
        }
    });

    map.addEventListener("pointermove", e => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.set(e.pointerId, e);

        if (activePointers.size === 2) {
            const pts = Array.from(activePointers.values());
            const dist = getDist(pts[0], pts[1]);
            const mid = getMid(pts[0], pts[1]);
            if (lastPinchDist && lastPinchDist > 0) {
                const factor = dist / lastPinchDist;
                const newScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, mapScale * factor));
                mapScale = newScale;
                if (lastPinchMid) {
                    mapTx += (mid.x - lastPinchMid.x);
                    mapTy += (mid.y - lastPinchMid.y);
                }
                applyMapTransform();
            }
            lastPinchDist = dist;
            lastPinchMid = mid;
            gestureMoved = true;
        } else if (activePointers.size === 1 && mapScale > 1 && lastPanPoint) {
            const dx = e.clientX - lastPanPoint.x;
            const dy = e.clientY - lastPanPoint.y;
            if (Math.hypot(dx, dy) > 4) gestureMoved = true;
            mapTx += dx;
            mapTy += dy;
            lastPanPoint = { x: e.clientX, y: e.clientY };
            applyMapTransform();
        }
    });

    const endPointer = e => {
        activePointers.delete(e.pointerId);
        if (activePointers.size < 2) {
            lastPinchDist = null;
            lastPinchMid = null;
        }
        if (activePointers.size === 1) {
            const remaining = Array.from(activePointers.values())[0];
            lastPanPoint = { x: remaining.clientX, y: remaining.clientY };
        } else if (activePointers.size === 0) {
            lastPanPoint = null;
        }
    };

    map.addEventListener("pointerup", endPointer);
    map.addEventListener("pointercancel", endPointer);
    map.addEventListener("pointerleave", endPointer);

    // Optional double-tap to reset zoom
    let lastTapTime = 0;
    map.addEventListener("touchend", e => {
        if (e.touches.length > 0) return;
        const now = Date.now();
        if (now - lastTapTime < 280 && mapScale > 1) {
            resetMapZoom();
        }
        lastTapTime = now;
    });

    // Mouse wheel zoom support for desktop/laptop testing
    map.addEventListener("wheel", e => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 1.15 : 0.87;
        mapScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, mapScale * delta));
        if (mapScale === 1) {
            mapTx = 0;
            mapTy = 0;
        }
        applyMapTransform();
    }, { passive: false });
}

function renderStudent() {
    renderStudentTeamButtons();
    if (!myTeam) return;
    if (playerName) {
        $("playerBadge").textContent = `${playerName} · ${teamName(myTeam)}`;
    }
    $("studentScene").src = sceneUrl(state.imageId);
    $("studentPhase").textContent = `${state.phase || "idle"} · ${teamName(myTeam)}`;
    $("studentTimer").textContent = state.deadline && ["playing", "rsp"].includes(state.phase)
        ? `${Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000))}s`
        : (state.phase === "stopped" ? "Stopped" : "");
    const mine = submissions[myTeam];
    $("studentNotice").textContent = state.phase === "playing"
        ? (mine ? "Your team has submitted. Wait for the reveal." : "Find the hidden explorer and tap your answer.")
        : (state.phase === "revealed" ? "Answers revealed. Check the classroom display." : `Waiting: ${state.phase || "idle"}`);
    const inner = $("studentMapInner") || $("studentMap");
    if (inner) {
        inner.style.pointerEvents = state.phase === "playing" && !mine ? "auto" : "none";
    }
    $("myPin").innerHTML = mine
        ? pinHTML(mine.x, mine.y, teams.find(t => t.id === myTeam).color, "Your team")
        : pendingPin
            ? pinHTML(pendingPin.x, pendingPin.y, teams.find(t => t.id === myTeam).color, "Your selection")
            : "";

    const inTie = !!tie && tie.teams?.includes(myTeam);
    show("studentBattle", inTie && tie.phase === "preparing");
    if (inTie && tie.phase === "preparing") {
        const ready = !!tie.readiness?.[myTeam];
        $("readyBtn").disabled = ready;
        $("studentReadyState").textContent = ready
            ? "Your team is ready! Waiting for the other team…"
            : "Confirm when your team is ready.";
    }
    show("rspModal", inTie && tie.phase === "rsp");
    if (inTie && tie.phase === "rsp") {
        $("rspCountdown").textContent = `${Math.max(0, Math.ceil((tie.deadline - Date.now()) / 1000))}`;
        const chosen = !!tie.choices?.[myTeam];
        $("rspStatus").textContent = chosen ? `Locked: ${tie.choices[myTeam]}` : "Choose once. Your choice is locked.";
        document.querySelectorAll("[data-choice]").forEach(b => {
            b.disabled = chosen || Date.now() >= tie.deadline;
            b.classList.toggle("selected", tie.choices?.[myTeam] === b.dataset.choice);
            b.style.opacity = chosen && tie.choices[myTeam] !== b.dataset.choice ? ".35" : "1";
        });
    }

    const resultModal = $("studentResult");
    if (tie?.phase === "complete" && tie.teams?.includes(myTeam)) {
        const won = tie.winner === myTeam;
        const key = `tie:${tie.id || state.roundId}:${won ? "win" : "lose"}`;
        $("studentResultTitle").textContent = won ? "🎉 Your team won!" : "Better luck next time!";
        $("studentResultText").textContent = won
            ? "Congratulations! Your team wins the point."
            : `${teamName(tie.winner)} won the tie-breaker.`;
        applyResultVignette(resultModal, won ? "win" : "lose");
        show("studentResult", true);
        if (lastResultKey !== key) {
            lastResultKey = key;
            playSound(won ? "win" : "lose", true);
        }
    } else if (state.phase === "revealed" && (state.winner || state.noWinner)) {
        const won = !!state.winner && state.winner === myTeam;
        const key = `round:${state.roundId}:${state.winner || "none"}:${won ? "win" : "lose"}`;
        $("studentResultTitle").textContent = won ? "🎉 Your team wins!" : (state.noWinner ? "No winner this round!" : "Round complete!");
        $("studentResultText").textContent = state.noWinner
            ? "No team found the hidden explorer inside the target zone."
            : `${teamName(state.winner)} found the hidden explorer!`;
        applyResultVignette(resultModal, won ? "win" : "lose");
        show("studentResult", true);
        if (lastResultKey !== key) {
            lastResultKey = key;
            playSound(won ? "win" : "lose", true);
        }
    } else if (state.phase === "playing" || state.phase === "idle") {
        lastResultKey = null;
        applyResultVignette(resultModal, null);
    }
}

function renderTeacher() {
    $("teacherConnection").textContent = "Live · Firebase connected";
    const qrIsOpen = state.qrSplashOpen !== false;
    $("qrSplashStatus").textContent = qrIsOpen ? "QR splash screen is OPEN" : "QR splash screen is CLOSED";
    $("openQrSplash").disabled = qrIsOpen;
    $("closeQrSplash").disabled = !qrIsOpen;
    const roundActive = ["playing", "paused"].includes(state.phase);
    if ($("imageSelect")) {
        $("imageSelect").disabled = roundActive;
        if (state.imageId && $("imageSelect").value !== state.imageId) {
            $("imageSelect").value = state.imageId;
        }
    }
    if ($("imageLockStatus")) {
        $("imageLockStatus").textContent = roundActive
            ? "🔒 Locked during round"
            : "🔓 Unlocked — choose next scene";
        $("imageLockStatus").classList.toggle("locked", roundActive);
    }
    if ($("teacherTimer")) {
        if (state.deadline && state.phase === "playing") {
            const left = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
            $("teacherTimer").textContent = left ? `⏱ ${left}s left` : "⏱ Time's up!";
        } else if (state.phase === "paused") {
            $("teacherTimer").textContent = "⏸ Paused";
        } else if (state.phase === "revealed" || state.phase === "stopped") {
            $("teacherTimer").textContent = "⏹ Timer stopped";
        } else {
            $("teacherTimer").textContent = "⏱ Idle";
        }
    }

    const activeEl = document.activeElement;
    const isEditingTeamName = activeEl?.dataset?.teamNameInput;

    if (!isEditingTeamName) {
        $("teacherTeams").innerHTML = teams.map(t => {
            const count = Object.values(players).filter(p => p.team === t.id).length;
            const currentName = teamName(t.id);
            return `
                <div class="team" style="--team:${t.color};display:block">
                    <div class="row" style="margin-bottom:8px">
                        <input type="text" data-team-name-input="${t.id}" value="${escapeHtml(currentName)}" maxlength="24" style="flex:1;min-width:110px" aria-label="Rename ${escapeHtml(currentName)}" />
                        <button type="button" data-save-team-name="${t.id}" class="secondary">Save</button>
                    </div>
                    <div class="row">
                        <b>${escapeHtml(currentName)}</b>
                        <strong class="score fill">${scores[t.id] || 0}</strong>
                    </div>
                    <div class="controls">
                        <button data-score="${t.id}" data-delta="-1" class="secondary">−</button>
                        <button data-score="${t.id}" data-delta="1">+1</button>
                        <small>${count} player${count === 1 ? "" : "s"}</small>
                    </div>
                </div>
            `;
        }).join("");

        document.querySelectorAll("[data-score]").forEach(b => {
            b.onclick = () => update(R("scores"), {
                [b.dataset.score]: Math.max(0, (scores[b.dataset.score] || 0) + Number(b.dataset.delta))
            });
        });

        document.querySelectorAll("[data-save-team-name]").forEach(b => {
            b.onclick = async () => {
                const id = b.dataset.saveTeamName;
                const input = document.querySelector(`[data-team-name-input="${id}"]`);
                const val = input?.value.trim() || teams.find(t => t.id === id)?.name || id;
                await update(R("teamNames"), { [id]: val });
            };
        });

        document.querySelectorAll("[data-team-name-input]").forEach(input => {
            input.addEventListener("keydown", async e => {
                if (e.key === "Enter") {
                    const id = input.dataset.teamNameInput;
                    const val = input.value.trim() || teams.find(t => t.id === id)?.name || id;
                    input.blur();
                    await update(R("teamNames"), { [id]: val });
                }
            });
        });
    }

    $("submissionStatus").innerHTML = teams.map(t =>
        `<div>${escapeHtml(teamName(t.id))}: ${submissions[t.id] ? "Submitted" : "Waiting"}</div>`
    ).join("");
    $("tieStatus").textContent = tie ? `${tie.phase}: ${tie.teams.map(teamName).join(", ")}` : "No tie-breaker active.";
    $("teacherReadiness").textContent = tie?.phase === "preparing"
        ? tie.teams.map(id => `${teamName(id)} — ${tie.readiness?.[id] ? "Ready" : "Waiting"}`).join(" · ")
        : "";
}

async function startRound() {
    const imageId = $("imageSelect").value,
        duration = Number($("duration").value),
        id = push(R("rounds")).key,
        now = Date.now();
    await set(R("submissions"), null);
    await set(R("tiebreaker"), null);
    await update(R("state"), {
        roundId: id,
        roundNumber: (state.roundNumber || 0) + 1,
        imageId,
        phase: "playing",
        startedAt: now,
        duration,
        deadline: duration ? now + duration * 1000 : null,
        winner: null,
        noWinner: false,
        publicAnswer: null
    });
}

async function reveal() {
    if (!state.roundId) return;
    const submitted = (await get(R("submissions"))).val() || {};
    const target = targetZones[state.imageId];
    if (!target) {
        alert("There is no target zone configured for this scene.");
        return;
    }
    const submittedTeams = teams.filter(team => submitted[team.id]);
    if (!submittedTeams.length) {
        alert("No teams have submitted.");
        return;
    }
    const winners = submittedTeams
        .filter(team => {
            const pin = submitted[team.id];
            const xDistance = (pin.x - target.cx) / target.rx;
            const yDistance = (pin.y - target.cy) / target.ry;
            return (xDistance * xDistance) + (yDistance * yDistance) <= 1;
        })
        .map(team => team.id);

    await update(R("state"), {
        phase: "revealed",
        deadline: null,
        publicAnswer: { x: target.cx, y: target.cy },
        noWinner: winners.length === 0,
        revealedAt: Date.now()
    });

    if (winners.length === 1) {
        await award(winners[0]);
    } else if (winners.length > 1) {
        await beginTie(winners);
    }
}

async function award(team) {
    const key = state.roundId;
    const awardTx = await runTransaction(R(`awarded/${key}`), v => v ? undefined : { team, at: Date.now() });
    if (awardTx.committed) await runTransaction(R(`scores/${team}`), v => (v || 0) + 1);
    await update(R("state"), { winner: team, phase: "revealed" });
}

async function beginTie(ids) {
    const timeout = Number($("prepTimeout")?.value || 0),
        now = Date.now();
    await set(R("tiebreaker"), {
        id: push(R("tiebreaker")).key,
        teams: ids,
        phase: "preparing",
        readiness: {},
        choices: {},
        startedAt: now,
        preparationDeadline: timeout ? now + timeout * 1000 : null,
        round: 1
    });
    await update(R("state"), { phase: "tie-preparing" });
}

async function startRsp() {
    const tie = (await get(R("tiebreaker"))).val();
    if (!tie) return;
    const now = Date.now();
    await update(R("tiebreaker"), { phase: "rsp", choices: {}, deadline: now + 10000, round: tie.round || 1 });
    await update(R("state"), { phase: "rsp", deadline: now + 10000 });
}

async function submitChoice(choice) {
    const tie = (await get(R("tiebreaker"))).val();
    if (!tie || tie.phase !== "rsp" || Date.now() > tie.deadline) return;
    await runTransaction(R(`tiebreaker/choices/${myTeam}`), v => v || choice);
}

function decideRSP(tie) {
    const active = tie.teams.filter(id => tie.choices?.[id]);
    if (active.length < 2) return { winner: active[0] || null, remaining: active };
    const beats = { rock: "scissors", scissors: "paper", paper: "rock" };
    const losing = new Set();
    active.forEach(id => {
        if (active.some(other => beats[tie.choices[other]] === tie.choices[id])) losing.add(id);
    });
    const remain = active.filter(id => !losing.has(id));
    if (remain.length === 1) return { winner: remain[0], remaining: remain };
    if (remain.length >= 2) return { winner: null, remaining: remain };
    return { winner: null, remaining: active };
}

async function resolveRsp() {
    let tie = (await get(R("tiebreaker"))).val();
    if (!tie || tie.phase !== "rsp") return;
    const res = decideRSP(tie);
    if (res.winner) {
        await update(R("tiebreaker"), { phase: "complete", winner: res.winner, results: tie.choices, completedAt: Date.now() });
        await award(res.winner);
    } else {
        await update(R("tiebreaker"), { phase: "rsp", teams: res.remaining, choices: {}, deadline: Date.now() + 10000, round: (tie.round || 1) + 1 });
    }
}

async function cancelTie() {
    await set(R("tiebreaker"), null);
    await update(R("state"), { phase: "revealed", tieCancelled: true });
}

if (role === "display") { listen(); }

if (role === "student") {
    $("joinBtn").disabled = true;
    $("playerName").addEventListener("input", () => {
        $("joinBtn").disabled = !$("playerName").value.trim() || !myTeam;
    });
    renderStudentTeamButtons();
    $("joinBtn").onclick = async () => {
        playerName = $("playerName").value.trim();
        await set(R(`players/${playerId}`), {
            name: playerName,
            team: myTeam,
            connected: true,
            lastSeen: Date.now()
        });
        $("join").classList.add("hidden");
        $("play").classList.remove("hidden");
        $("playerBadge").textContent = `${playerName} · ${teamName(myTeam)}`;
        listen();
    };

    initStudentTouchControls();

    const clickTarget = $("studentMapInner") || $("studentMap");
    clickTarget.addEventListener("click", e => {
        if (gestureMoved) {
            gestureMoved = false;
            return;
        }
        if (state.phase !== "playing" || submissions[myTeam]) return;
        const r = e.currentTarget.getBoundingClientRect();
        pendingPin = {
            x: Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)),
            y: Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100))
        };
        $("myPin").innerHTML = pinHTML(pendingPin.x, pendingPin.y, teams.find(t => t.id === myTeam).color);
        show("confirmModal", true);
    });

    // Fullscreen controls (works on iPad, iPhone, Android phones & tablets)
    $("fullscreenBtn")?.addEventListener("click", () => setStudentFullscreen(true));
    $("exitFullscreenBtn")?.addEventListener("click", () => setStudentFullscreen(false));

    $("cancelPin").onclick = () => show("confirmModal", false);
    $("submitPin").onclick = async () => {
        if (!pendingPin) return;
        await runTransaction(R(`submissions/${myTeam}`), v => v || { ...pendingPin, playerId, at: Date.now() });
        pendingPin = null;
        show("confirmModal", false);
        renderStudent();
    };
    $("readyBtn").onclick = async () => {
        const tie = (await get(R("tiebreaker"))).val();
        if (tie?.phase !== "preparing" || !tie.teams.includes(myTeam)) return;
        await set(R(`tiebreaker/readiness/${myTeam}`), true);
        const fresh = (await get(R("tiebreaker"))).val();
        if (fresh?.teams.every(id => id === myTeam || fresh.readiness?.[id])) await startRsp();
    };
    document.querySelectorAll("[data-choice]").forEach(b => b.onclick = () => submitChoice(b.dataset.choice));
    $("closeStudentResult").onclick = () => {
        show("studentResult", false);
        applyResultVignette($("studentResult"), null);
    };
    listen();
}

if (role === "teacher") {
    listen();
    $("imageSelect").addEventListener("change", () => {
        if (["playing", "paused"].includes(state.phase)) {
            $("imageSelect").value = state.imageId || "scene_01";
            return;
        }
        update(R("state"), { imageId: $("imageSelect").value });
    });
    $("openQrSplash").onclick = () => update(R("state"), { qrSplashOpen: true });
    $("closeQrSplash").onclick = () => update(R("state"), { qrSplashOpen: false });
    $("startRound").onclick = startRound;
    $("reveal").onclick = reveal;
    $("pause").onclick = async () => update(R("state"), { phase: state.phase === "paused" ? "playing" : "paused" });
    if ($("stopTimer")) {
        $("stopTimer").onclick = async () => {
            if (timerHandle) {
                clearInterval(timerHandle);
                timerHandle = null;
            }
            await update(R("state"), {
                phase: "stopped",
                deadline: null
            });
        };
    }
    $("resetRound").onclick = async () => {
        await set(R("submissions"), null);
        await set(R("tiebreaker"), null);
        await update(R("state"), { phase: "idle", deadline: null, winner: null, noWinner: false, publicAnswer: null });
    };
    $("resetGame").onclick = async () => {
        if (confirm("Reset all scores, players, and game data? This sets every team back to 0 members.")) {
            await set(R("scores"), Object.fromEntries(teams.map(t => [t.id, 0])));
            await set(R("players"), null);
            await set(R("submissions"), null);
            await set(R("tiebreaker"), null);
            await set(R("awarded"), null);
            await set(R("state"), { phase: "idle", roundNumber: 0 });
        }
    };
    if ($("saveAnswer")) {
        $("saveAnswer").onclick = async () => {
            const x = Number($("answerX").value), y = Number($("answerY").value);
            if (x < 0 || x > 100 || y < 0 || y > 100) return alert("Coordinates must be between 0 and 100.");
            await set(R(`privateAnswers/${$("imageSelect").value}`), { x, y });
            $("answerStatus").textContent = "Coordinates saved.";
        };
    }
    $("advanceTie").onclick = startRsp;
    $("cancelTie").onclick = cancelTie;
    $("testWin").onclick = () => playSound("win");
    $("testLose").onclick = () => playSound("lose");
}

function playSound(which, silent = false) {
    const a = new Audio(`sounds/${which}.mp3`);
    a.volume = $("soundOn")?.checked === false ? 0 : 0.8;
    a.play().catch(() => {
        if (!silent) alert("Audio playback was blocked or the MP3 file is missing.");
    });
}

setInterval(async () => {
    if (role === "teacher" || role === "display") {
        if (role === "teacher" && $("teacherTimer") && state.phase === "playing" && state.deadline) {
            const left = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
            $("teacherTimer").textContent = left ? `⏱ ${left}s left` : "⏱ Time's up!";
        }
        if (state.phase === "playing" && state.deadline && Date.now() >= state.deadline && role === "teacher") {
            $("reveal")?.click();
        }
            if (tie?.phase === "preparing" && tie.preparationDeadline && Date.now() >= tie.preparationDeadline && role === "teacher") {
            $("tieStatus").textContent += " · Preparation timeout — use override or cancel.";
        }
        if (tie?.phase === "rsp" && tie.deadline && Date.now() >= tie.deadline && role === "teacher") {
            await resolveRsp();
        }
    }
    if (role === "student" && tie?.phase === "rsp" && tie.deadline && Date.now() >= tie.deadline) {
        $("rspStatus").textContent = "Time is up. Waiting for results.";
    }
}, 500);
