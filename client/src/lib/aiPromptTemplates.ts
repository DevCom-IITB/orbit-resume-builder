const PROJECTS_PROMPT = `I am preparing this project for my resume. Analyze this project/codebase thoroughly to extract all technical details, metrics, and statements needed for a high-impact resume entry.

### Step 1: Classify the Project
Identify which category best fits this project:
A. Tech — Software, Web/Mobile Apps, Hardware/VLSI/Embedded, AI/ML, Quant, Compilers/Systems/Infra, or DevTools
B. Research — Academic/Lab Research, BTP/DDP/Thesis, Literature/Methodological Innovation, or Publications
C. Core — Mechanical, Electrical, Chemical, Aerospace, Civil, CAD/FEA/CFD, Controls, Robotics, or Physical Simulations
*If the project is a hybrid (e.g., an AI/ML research project, or a Tech + Core robotics build), combine the relevant checklists below.*

### Step 2: Gather All Required Details & Metrics
Extract every verified fact available in the codebase/docs. For any field or metric not present, DO NOT invent or estimate it—flag it in Step 3.

#### Core Metadata (Required for all projects)
- Title: Official project name
- Organization / Context: Professor, mentor, course code/name, lab, club, company, competition, or "Self-Project"
- Timeline: Start–End dates (e.g., "Jan 2025 - Apr 2025", "Summer 2025", or "Ongoing")
- One-line Summary: Concise description of the problem solved and what was built

#### Category-Specific Metrics & Technical Details
**If Category A — Tech (Software / Hardware / AI-ML / Quant / Systems-Infra-Tools):**
- Architecture & Stack: Exact languages, frameworks, libraries, databases, hardware/FPGA/EDA tools, or infra/CI-CD used.
- Scale & Volume: Requests/sec, concurrent users, dataset/DB size, endpoints/modules built, or backtest universe/horizon.
- Performance & Optimization: Latency reduction (p95/avg ms), throughput/speedup, memory/power/clock-speed gains, or model/strategy metrics (Accuracy, F1, RMSE, Sharpe ratio, Max Drawdown, Win Rate).
- Reliability & Adoption: Test coverage %, benchmark/baseline comparisons, live deployment, active users, downloads, or GitHub stars.

**If Category B — Research (Lab / Thesis / Academic / Publications):**
- Problem & Novelty: Research gap addressed, core hypothesis, and how the approach differs from existing literature/baselines.
- Methodology & Experimental Setup: Mathematical formulation, algorithms/models, datasets or lab setup, simulation/compute environment, and baselines compared against.
- Quantitative Findings: Exact evaluation metrics, % improvement over baselines, ablation study results, error bounds, or statistical significance.
- Deliverables & Recognition: Paper/preprint status, technical report, open-source release, or faculty/lab validation.

**If Category C — Core (Mech / Elec / Chem / Aero / Civil / Robotics / Simulations):**
- Design & Tools: Exact engineering tools (SolidWorks, ANSYS, OpenFOAM, MATLAB/Simulink, ROS, KiCad, Aspen, SPICE) and hardware/sensors/materials.
- Engineering Specs: Dimensions, weight, BOM cost, power rating, operating conditions, factor of safety, or bandwidth.
- Simulation & Validation: Mesh/grid size, convergence criteria, efficiency %, error/settling time, thermal/structural limits, and simulation vs. physical prototype comparison.
- Outcomes: Lab/field test results, prototype milestones, or competition rank/awards.

### Step 3: Fallbacks & Missing Information
- If any category-specific field or metric is not applicable to this project, skip it cleanly.
- If any important detail (e.g., timeline, professor/course name, user count, baseline comparison, or your individual contribution in a team) is missing from the codebase, list concise questions at the bottom under "Missing Info Needed From You".
- Strictly do not invent metrics, scale, tools, or outcomes.

### Step 4: Output Format (Paste-Ready for Resume Builder)
Provide the final output in clean plain text (no LaTeX, no code blocks around the summary) using this exact structure:

Title: <project name>
Organization: <professor / course / lab / club / company, or leave blank if self-project>
Timeline: <duration>
Summary: <one-line factual summary>

Bullets:
- <15-35 word bullet starting with a strong technical action verb, naming exact tools and verified metrics>
(3-4 bullets total; fewer if the project scope is small)

Missing Info Needed From You:
- <Question 1, if any>`

const EXPERIENCE_PROMPT = `I am preparing this internship/work experience for my college placement resume (IIT Bombay style). Analyze any available work/project artifacts here (and ask me targeted questions for details not in the repo) to extract everything needed for a high-impact resume entry.

### Step 1: Gather All Required Details & Metrics
Extract every verified fact available. For any field or metric not present, DO NOT invent or estimate it—flag it in Step 2.

#### A. Role Metadata
- Role / Title: Official role or position name
- Organization: Company, lab, institute, professor, startup, or team name
- Location: City, institute, or "Remote" (leave blank if unknown)
- Timeline: Duration (e.g., "May 2025 - Jul 2025", "Summer 2025", or "Ongoing")

#### B. Contributions, Scope & Impact
- Core Deliverables: Specific features, systems, pipelines, models, analyses, or research tasks I personally built or owned.
- Tech Stack & Tools: Exact languages, frameworks, infrastructure, databases, or engineering/research tools used.
- Scale & Volume: Users/customers impacted, daily requests, dataset/records processed, endpoints/modules shipped, or team size collaborated with.
- Quantified Impact & Results: Measurable improvements (% latency/cost/error reduction, time saved, revenue/conversion/profit lift, model accuracy/speedup, or test coverage).
- Milestones & Recognition: Production launches, client/stakeholder adoption, reports/publications, or PPO/award if applicable.

### Step 2: Fallbacks & Missing Information
- If any field or metric is not applicable to this role, skip it cleanly.
- If key details (exact dates, location, user/business impact, before-vs-after numbers, or team size) are missing, list concise questions at the bottom under "Missing Info Needed From You".
- Strictly do not invent metrics, impact, scale, team size, location, or tools—and do not claim production deployment or optimization unless verified.

### Step 3: Output Format (Paste-Ready for Resume Builder)
Provide the final output in clean plain text (no LaTeX, no code blocks around the summary) using this exact structure:

Title: <role title>
Organization: <company / lab / institute / startup>
Location: <city / Remote, or leave blank if unknown>
Timeline: <duration>

Bullets:
- <15-35 word bullet starting with a strong action verb, naming exact tools and verified metrics>
(3-4 bullets total; 1-2 if the scope is short)

Missing Info Needed From You:
- <Question 1, if any>`

const SECTION_AI_PROMPTS: Record<string, string> = {
    key_projects: PROJECTS_PROMPT,
    other_projects: PROJECTS_PROMPT,
    experience: EXPERIENCE_PROMPT,
    professional_experience: EXPERIENCE_PROMPT,
}

export function getPromptForSection(sectionKey: string): string | null {
    return SECTION_AI_PROMPTS[sectionKey] ?? null
}