(() => {
    const canvas = document.getElementById("canvas-secret");
    const ctx = canvas.getContext("2d");
    const PHRASE = "COLLAPSE";
    const DENSITY = 0.007;
    const LETTER_DENSITY = DENSITY * 3.5;
    const PARTICLE_SIZE = 1.6;
    const SPEED = 20;
    const DESKTOP_LAYOUT = { lines: [PHRASE], textWidth: 0.5, textHeight: 0.32 };
    const MOBILE_LAYOUT = { lines: ["CO", "LL", "AP", "SE"], textWidth: 0.6, textHeight: 0.6 };
    const MOBILE_QUERY = window.matchMedia("(max-width: 600px)");
    const LINE_SPACING = 1.25;
    const FONT_FAMILY = "Arial Black, Arial, Helvetica, sans-serif";
    const SAMPLE_STEP = 1;
    const BURST_COUNT = 450;
    const DRAG_PER_PIXEL = 2.5;
    const HOLD_PER_SECOND = 60;
    const DRAG_PARTICLE_LIMIT = 9000;
    const BURST_START_SPREAD = 14;
    const BURST_END_SPREAD = 85;
    const BURST_EASE_SECONDS = 1.6;
    const BURST_MIN_LIFE = 2;
    const BURST_MAX_LIFE = 8;
    const BURST_SHRINK_SECONDS = 1.2;
    const maskCanvas = document.createElement("canvas");
    const maskCtx = maskCanvas.getContext("2d");
    let width = 0;
    let height = 0;
    let dpr = 1;
    let particles = [];
    let letterLanes = [];
    let burstParticles = [];
    const heldPointers = new Map();

    function currentLayout() {
        return MOBILE_QUERY.matches ? MOBILE_LAYOUT : DESKTOP_LAYOUT;
    }

    function buildLetterLanes() {
        maskCanvas.width = width;
        maskCanvas.height = height;
        maskCtx.clearRect(0, 0, width, height);
        const layout = currentLayout();
        const lines = layout.lines;
        const setFont = (size) => {
            maskCtx.font = `900 ${size}px ${FONT_FAMILY}`;
        };
        const widestLine = () => Math.max(...lines.map((line) => maskCtx.measureText(line).width));
        let fontSize = height * layout.textHeight / lines.length;
        setFont(fontSize);
        const targetWidth = width * layout.textWidth;
        const lineWidth = widestLine();
        if (lineWidth > targetWidth) {
            fontSize *= targetWidth / lineWidth;
            setFont(fontSize);
        }
        const phraseMetrics = maskCtx.measureText(PHRASE);
        const ascent = phraseMetrics.actualBoundingBoxAscent;
        const descent = phraseMetrics.actualBoundingBoxDescent;
        const lineStep = (ascent + descent) * LINE_SPACING;
        const blockHeight = lineStep * (lines.length - 1) + ascent + descent;
        const firstBaseline = (height - blockHeight) / 2 + ascent;
        maskCtx.fillStyle = "#000";
        maskCtx.textBaseline = "alphabetic";
        letterLanes = [];
        const placedLines = lines.map((line, index) => {
            const startX = (width - maskCtx.measureText(line).width) / 2;
            const baseline = firstBaseline + index * lineStep;
            maskCtx.fillText(line, startX, baseline);
            return { line, startX, baseline };
        });
        const pixels = maskCtx.getImageData(0, 0, width, height).data;
        for (const { line, startX, baseline } of placedLines) {
            collectLanes(line, startX, baseline, ascent, descent, pixels);
        }
    }

    function collectLanes(line, startX, baseline, ascent, descent, pixels) {
        let cursorX = startX;
        for (const character of line) {
            const letterMetrics = maskCtx.measureText(character);
            const letterLeft = Math.max(0, Math.floor(cursorX));
            const letterRight = Math.min(width, Math.ceil(cursorX + letterMetrics.width));
            const top = Math.max(0, Math.floor(baseline - ascent));
            const bottom = Math.min(height, Math.ceil(baseline + descent));
            for (let x = letterLeft; x < letterRight; x += SAMPLE_STEP) {
                let runStart = -1;
                for (let y = top; y < bottom; y += SAMPLE_STEP) {
                    const index = (y * width + x) * 4;
                    const inside = pixels[index + 3] > 128;
                    if (inside && runStart === -1) {
                        runStart = y;
                    }
                    if (!inside && runStart !== -1) {
                        letterLanes.push({
                            x,
                            top: runStart,
                            bottom: y
                        });
                        runStart = -1;
                    }
                }
                if (runStart !== -1) {
                    letterLanes.push({
                        x,
                        top: runStart,
                        bottom
                    });
                }
            }
            cursorX += letterMetrics.width;
        }
    }

    function randomLane() {
        if (!letterLanes.length) {
            return null;
        }
        return letterLanes[Math.floor(Math.random() * letterLanes.length)];
    }

    function createParticles() {
        particles = [];
        const backgroundCount = Math.floor(width * height * DENSITY);
        for (let i = 0; i < backgroundCount; i++) {
            particles.push({
                x: Math.random() * width,
                y: Math.random() * height,
                lane: null
            });
        }
        const letterArea = letterLanes.reduce((area, lane) => area + (lane.bottom - lane.top), 0);
        const letterCount = Math.floor(letterArea * LETTER_DENSITY);
        for (let i = 0; i < letterCount; i++) {
            const lane = randomLane();
            if (!lane) {
                break;
            }
            particles.push({
                x: lane.x + Math.random(),
                y: lane.top + Math.random() * (lane.bottom - lane.top),
                lane
            });
        }
    }

    function resetParticle(particle) {
        if (!particle.lane) {
            particle.x = Math.random() * width;
            particle.y = -PARTICLE_SIZE;
            return;
        }
        const lane = randomLane();
        particle.lane = lane;
        particle.x = lane.x + Math.random();
        particle.y = lane.bottom;
    }

    // A burst adds its own particles and never touches the field or an earlier burst, so each one runs its course alone.
    // Particles start at random points on the line between the two places, which are the same place for a tap.
    function addBurst(count, fromX, fromY, toX, toY) {
        for (let i = 0; i < count; i++) {
            const along = Math.random();
            const angle = Math.random() * Math.PI * 2;
            // Bell-shaped spread: densest in the middle, with no visible edge against the field.
            const distance = Math.sqrt(-2 * Math.log(1 - Math.random()));
            burstParticles.push({
                x: fromX + (toX - fromX) * along,
                y: fromY + (toY - fromY) * along,
                unitX: Math.cos(angle) * distance,
                unitY: Math.sin(angle) * distance,
                age: 0,
                life: BURST_MIN_LIFE + Math.random() * (BURST_MAX_LIFE - BURST_MIN_LIFE)
            });
        }
    }

    function pressPointer(event) {
        if (event.button !== 0) {
            return;
        }
        // Keeps the drag going when it leaves the canvas, and reports its end wherever that happens.
        canvas.setPointerCapture(event.pointerId);
        const { offsetX: x, offsetY: y } = event;
        heldPointers.set(event.pointerId, { x, y, lastX: x, lastY: y });
        addBurst(BURST_COUNT, x, y, x, y);
    }

    function movePointer(event) {
        const pointer = heldPointers.get(event.pointerId);
        if (pointer) {
            pointer.x = event.offsetX;
            pointer.y = event.offsetY;
        }
    }

    function emitFromPointers(dt) {
        for (const pointer of heldPointers.values()) {
            const distance = Math.hypot(pointer.x - pointer.lastX, pointer.y - pointer.lastY);
            // Long scribbles thin out their own new particles rather than slow the page or cut earlier ones short.
            const room = Math.max(0, 1 - burstParticles.length / DRAG_PARTICLE_LIMIT);
            const count = (distance * DRAG_PER_PIXEL + dt * HOLD_PER_SECOND) * room;
            // Rounds up or down at random, so that fractions of a particle even out over the frames.
            addBurst(Math.floor(count + Math.random()), pointer.lastX, pointer.lastY, pointer.x, pointer.y);
            pointer.lastX = pointer.x;
            pointer.lastY = pointer.y;
        }
    }

    function updateBursts(dt) {
        for (const particle of burstParticles) {
            particle.age += dt;
            particle.y += SPEED * dt;
        }
        burstParticles = burstParticles.filter((particle) => particle.age < particle.life);
    }

    function traceBursts() {
        for (const particle of burstParticles) {
            const eased = 1 - Math.exp(-particle.age / BURST_EASE_SECONDS);
            const spread = BURST_START_SPREAD + (BURST_END_SPREAD - BURST_START_SPREAD) * eased;
            // Shrinking away at the end keeps particles from blinking out.
            const size = PARTICLE_SIZE * Math.min(1, (particle.life - particle.age) / BURST_SHRINK_SECONDS);
            ctx.rect(particle.x + particle.unitX * spread, particle.y + particle.unitY * spread, size, size);
        }
    }

    function update(dt) {
        const movement = SPEED * dt;
        updateBursts(dt);
        emitFromPointers(dt);
        for (const particle of particles) {
            if (!particle.lane) {
                particle.y += movement;
                if (particle.y > height) {
                    resetParticle(particle);
                }
                continue;
            }
            particle.y -= movement;
            if (particle.y < particle.lane.top) {
                resetParticle(particle);
            }
        }
    }

    function draw() {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, width, height); /* * Downward-moving particles. */
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        for (const particle of particles) {
            if (!particle.lane) {
                ctx.rect(particle.x, particle.y, PARTICLE_SIZE, PARTICLE_SIZE);
            }
        }
        traceBursts();
        ctx.fill(); /* * Black text mask hides the background particles. */
        ctx.drawImage(maskCanvas, 0, 0); /* * Upward-moving particles. */
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        for (const particle of particles) {
            if (particle.lane) {
                ctx.rect(particle.x, particle.y, PARTICLE_SIZE, PARTICLE_SIZE);
            }
        }
        ctx.fill();
    }

    function resize() {
        width = window.innerWidth;
        height = window.innerHeight;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        buildLetterLanes();
        createParticles();
    }
    let lastTime = performance.now();

    function animate(now) {
        const dt = Math.min((now - lastTime) / 1000, 0.05);
        lastTime = now;
        update(dt);
        draw();
        requestAnimationFrame(animate);
    }
    window.addEventListener("resize", resize);
    resize();
    canvas.addEventListener("pointerdown", pressPointer);
    canvas.addEventListener("pointermove", movePointer);
    canvas.addEventListener("lostpointercapture", (event) => heldPointers.delete(event.pointerId));
    requestAnimationFrame(animate);
})();