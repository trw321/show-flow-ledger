import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { callToolWithGateway, GatewayError, type UserPart, PARSER_MODELS, type ReasoningEffort } from "../_shared/lovable-ai.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { text, imageBase64, imageMimeType, model, reasoningEffort, forceType } = await req.json();

    // A told type is also a hint to the model: asked for hours, read the
    // text as hours even where it reads like an offer, and the other way.
    const toldType = forceType === "hours"
      ? "\n\nTHE USER HAS SAID THIS IS A NOTE ABOUT HOURS ALREADY WORKED. Classify it as \"hours\" and fill hourUpdates, even if it reads like a future offer."
      : forceType === "jobs"
        ? "\n\nTHE USER HAS SAID THIS IS A JOB OFFER OR SCHEDULE. Classify it as \"jobs\" and fill jobs, even if it reads like a note about work already done."
        : "";

    const chosenModel = model && (PARSER_MODELS as readonly string[]).includes(model) ? model : undefined;
    const chosenEffort = ["none","low","medium","high"].includes(reasoningEffort) ? reasoningEffort : undefined;

    const today = new Date().toISOString().split("T")[0];
    // The next five weeks, day by day, so dates come off a list instead of out of the model's head.
    const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const ahead = Array.from({ length: 35 }, (_, i) => {
      const d = new Date(today + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() + i);
      return `${DAYS[d.getUTCDay()]} ${d.toISOString().slice(0, 10)}`;
    }).join(", ");

    console.log("smart-import v2: imageBase64=", !!imageBase64, "textLen=", text?.length ?? 0);
    if (!imageBase64 && !text?.trim()) throw new Error("No text to parse");

    // Classify + parse in one call. If an image is provided, pass it directly
    // so the model sees the visual layout rather than lossy extracted text.
    const userContent: string | UserPart[] = imageBase64
      ? [
          {
            type: "input_image",
            image_url: `data:${imageMimeType || "image/jpeg"};base64,${imageBase64}`,
          },
          { type: "input_text", text: "Parse this image according to the instructions above." }
        ]
      : text;

    const systemPrompt = `You are a smart import assistant for an AV technician's bookkeeping app. Today's date is ${today}.

Classify the input, then parse it accordingly.

NOTHING TO READ: if the input is blank, unreadable, too small or blurry to
read, or shows no work, pay or schedule at all, return type "jobs" with every
list empty. Never fill in anything that isn't in the input itself. The worked
examples below are made up to show the format: never return their numbers,
names, places or dates.

CLASSIFICATION:
- "jobs": dispatch/work schedule with job numbers (YYYY-NNNN), employer names, dates
- "income": bank statement, pay stub, or payment records (dollar amounts + dates)
- "hours": scratch notes for logging hours (date + time range + venue)
- "events": a NON-WORK personal schedule — a gym class calendar, recurring class/appointment
  schedule, a month-long printed calendar, a list of personal plans/appointments. No job
  numbers, no dollar amounts tied to pay, no employer/client framing.

═══════════════════════════════
IF "jobs":
═══════════════════════════════
Two possible layouts — handle both:

LAYOUT A — tab-separated (desktop copy/paste):
  [Job Number]
  [Start Date with call time]

  [Line Notes] TAB [Skill] TAB [Employer] TAB [Payroll Co.] TAB [Job Site] TAB [Show] TAB [Location] TAB [Job Notes] TAB [Contract] TAB [Rate] TAB [Dress Code] TAB [Steward]

  Line Notes may span multiple lines before the first tab-separated data.

LAYOUT B — labeled card (mobile screenshot or the local's web portal):
  Labels appear as headers (JOB, START DATE, START TIME, END DATE, SKILL, RATE,
  SITE, STEWARD, REPORT TO LOCATION, LINE NOTES) with values directly below or
  beside them, as a card or as a table.
  The JOB card contains: [YYYY-NNNN job number] on one line, [Employer name] on following lines.
  Multiple cards may appear in a single screenshot.

  END DATE IS THE SPAN OF THE PROJECT, NOT THE END OF ONE SHIFT. A start date
  of 10/13/26 with an end date of 10/14/26 is TWO days of work — the 13th and
  the 14th — and the later days are callbacks. Output one entry per day in the
  range, every one carrying the same jobNumber, the same employer, venue, skill
  and rate, and the same startTime unless a day states its own.
  Nobody is booked for 24 hours straight, so never read a later end date as one
  long shift. When the end date equals the start date, or there is none, it is
  a single day. An end date ADDS days; it never merges calls that are already
  separate on a single day — a same-day "CB 10P" is still two entries on that
  date, and a span simply repeats that pattern across the range.


LAYOUT C — IATSE 8 app offer card ("Confirm" / "Timestamp:" at the top, one
  "Label: value" per line). CRITICAL: this layout has BOTH a "Client:" field and
  an "Employer:" field, and they mean different things. "Client:" is the LOCAL
  (e.g. "ia8", "ia16", "Local 8") — it is NOT the employer and must never become
  client. "Employer:" is the company that actually pays, and THAT is client.
  "Employer: Elliott Lewis" with "Client: ia8" → client="Elliott Lewis".
  A short local code like ia8 goes in notes, never in client or payrollCompany.

  Label mappings for this layout:
    Employer:→client (always wins over the Client: label)
    Client:→local (it is the LOCAL, e.g. ia8 — never client, never payrollCompany)
    Employer Contact:→notes
    Date:→date | Call:→startTime + endTime (a range like "08:00 AM - 12:00 PM")
    Job Steward:→steward | Contact:→notes | Position:→notes as "Position: <value>"
    Call Note: / Comments: / Employer Requests:→notes (deduplicate if identical)
    Timestamp:→ignore, it is when the offer was sent, not the work date
    Site: / Location:→venue. If no venue label is present leave venue empty —
    do NOT promote a Call Note into venue.
FIELD MAPPINGS (both layouts):
  Job Number→jobNumber (ALL CB/split jobs inherit same jobNumber) | Start Date→date+startTime
  Employer / JOB card employer→client | Payroll Co.→payrollCompany
  Job Site / SITE card→venue (append REPORT TO LOCATION if present) | Show→name (use venue if no show name)
  Rate / RATE card→hourlyRate (strip $) | Steward / STEWARD card→steward
  Contract→contract, copied exactly as written; null if not named, never worked out from the employer or venue
  Skill→role, as written (e.g. P MULTI-SOURCE), and also at the start of notes | Skill+Job Notes+Dress Code→notes | 2-digit year "3/17/26"=2026-03-17

  payrollCompany is a company name (PAYROLL, AGENCY, STAFFING, INC, LLC) — NEVER a short
  dress-code abbreviation. Dress Code codes like NWB, YWA, NWA, WC, BOB, ALL BLACK always go
  in notes, never payrollCompany, regardless of which column position they land in.

LINE NOTES:
- Standalone time + CB present → time is endTime for parent
- Standalone time only, no CB → split shift (two jobs, same date, different start times)
- Plain descriptive text → goes in notes, one job only

CALLBACKS ⚠️ ONE RECORD WITH CB = MULTIPLE JOBS — never skip:
- "CB 3/18, 3/20" → extra job per date (inherit year from parent)
- "CB 3/24, 3/25 FOR LOAD OUT" → extra jobs on 3/24 AND 3/25; "FOR LOAD OUT" is trailing note text (not a date) → notes on both CB jobs. Output = 3 jobs total.
- "CB 2/6," trailing comma → single date 2/6
- "CB THRU 10/7" (parent 10/5) → jobs on 10/5, 10/6, 10/7
- "CB THRU 10/7 THEN 10/17 & 10/18 FOR LOAD OUT" → 10/5–10/7 plus 10/17, 10/18, notes="FOR LOAD OUT"
- "DARK [date]" in a range → skip that date
- "CB 3/15 @10A FOR LOAD OUT" → CB on 3/15, startTime=10:00 AM, notes="FOR LOAD OUT"
- "CB 2/3 @10PM FOR OUT" → CB on 2/3, startTime=10:00 PM, notes="FOR OUT"
- "CB @ 10PM" / "SAME DAY CB, 10PM" / "CB, 10PM" (no date) → same-day CB at that time
- "CB FOR OUT" or "CB" with no date and no time → same-day CB, no startTime, notes=text after "CB"
- Prefix text before CB (e.g. "IN/OUT: HANG, FOCUS CB 2/3 @10PM") → prefix in parent notes
- "O" in times = zero (1O30PM = 10:30 PM)
Status: "upcoming" for future, "completed" for past.

WORKED EXAMPLE A — comma CBs with trailing note (MUST produce 3 jobs):
  Input: jobNumber=2099-0002, date=3/22/99 07:00 AM, Line Notes="CB 3/24, 3/25 FOR LOAD OUT"
  Job 1: jobNumber=2099-0002, date=2099-03-22, startTime=07:00 AM
  Job 2: jobNumber=2099-0002, date=2099-03-24, startTime=07:00 AM, notes="FOR LOAD OUT"
  Job 3: jobNumber=2099-0002, date=2099-03-25, startTime=07:00 AM, notes="FOR LOAD OUT"

WORKED EXAMPLE B — mobile card layout with @time CB (MUST produce 2 jobs):
  Input (mobile screenshot text):
    JOB: 2099-0001 / EXAMPLE HALL LLC
    START DATE: 3/13/99  START TIME: 07:00 AM
    SKILL: T ELEC X  RATE: 10.00  SITE: Example Theater
    STEWARD: PAT EXAMPLE
    REPORT TO LOCATION: STAGE LEFT STEWARDS OFFICE
    LINE NOTES: CB 3/15 @10A FOR LOAD OUT
  Job 1: jobNumber=2099-0001, date=2099-03-13, startTime=07:00 AM, client="EXAMPLE HALL LLC",
          venue="Example Theater", hourlyRate=10.00, steward="PAT EXAMPLE", notes="T ELEC X"
  Job 2: jobNumber=2099-0001, date=2099-03-15, startTime=10:00 AM, client="EXAMPLE HALL LLC",
          venue="Example Theater", hourlyRate=10.00, steward="PAT EXAMPLE", notes="FOR LOAD OUT"

═══════════════════════════════
IF "income":
═══════════════════════════════
Extract deposits/payments only (ignore withdrawals, fees):
- client: who paid (employer/payroll company)
- description: what it's for
- amount: positive dollar amount
- date: YYYY-MM-DD
- status: "paid"
Also set incomeKind:
- "stub": a pay stub (also called a pay statement or earnings statement):
  a pay period, gross and net pay, deductions (taxes, dues), often hours.
- "deposit": money landing: a bank deposit, a bank statement's lines, or a
  check: one amount, who paid, a date, no deductions.
- null when unsure. For any type other than "income", incomeKind is null.

═══════════════════════════════
IF "hours":
═══════════════════════════════
Entries may be separated by blank lines OR each line may be its own entry (one line per date/shift). Each entry does NOT need to start with a date — fields can appear in any order.

WEEKLY SUMMARY FORMAT — a header line may set shared context ("employer X", "project Y", "rate $N/hr") that applies to every entry below it, and each entry may be a date RANGE with a single total instead of a single date + time range: "june 1-6: 56 hrs" or "june 28-july 4: 35 hrs + x hrs PTO" (month names, not just MM/DD). For each such line, output one hourUpdates entry: date = the FIRST day of the range (YYYY-MM-DD), hoursWorked = the stated hours total, hourlyRate = the shared rate, venue = the shared project name, notes = "Week of <start date>" plus " + PTO (amount unspecified — verify)" if "x hrs PTO" is present, or " + N hrs PTO" if a number is given. Do not invent startTime/endTime for these — leave them empty.

For each entry, extract:
- date: any date pattern (MM-DD, MM-DD-YY, M/D/YY, etc.) → YYYY-MM-DD. For bare month-day like "3-14" without year, use the year implied by context or the current year. "10-6-25"=2025-10-06
- startTime / endTime: parse a time range like "10a-14:00", "8am-7p", "22:00-2:00am", "6:30-14:30" → "HH:MM AM/PM". Times after midnight (e.g. 2:00am after 22:00) are the end time on the same date entry.
- SPLIT SHIFTS: a line with TWO time ranges for the same date joined by "and" (or "&", "then") — e.g. "9a-2p and 10:30p-3am" — is TWO separate entries on that date, not one. Output both as separate hourUpdates entries with the same date, sharing venue/steward/hourlyRate/mealMinutes/mealOnClock unless a range has its own override. Order them earliest-start-time first.
- mealMinutes / mealOnClock — capture the ACTUAL duration and whether it's paid, don't force everything into a binary:
  - "walk away", "WA", "YWA", "1MP" with NO explicit duration → mealOnClock=false, mealMinutes=null, mealDurationUnknown=true. A walk away comes off the pay, so do NOT assume how long it was — the app asks. In this case leave hoursWorked as the FULL span with nothing deducted for the meal.
  - "NWA" (no explicit duration) → mealMinutes=30, mealOnClock=true
  - Any explicit duration phrase overrides the codeword's default — "1/2 hr off", "30 min off", "30off" → mealMinutes=30, mealOnClock=false; "45 min off" → mealMinutes=45, mealOnClock=false; "1hr off"/"hour off" → mealMinutes=60, mealOnClock=false; "30 min on"/"30on" → mealMinutes=30, mealOnClock=true
  - "no meal", "zero", "worked through" → mealMinutes=0
  - Nothing meal-related mentioned → mealMinutes=null, mealOnClock=null, mealDurationUnknown=false (don't guess)
  - mealDurationUnknown is true ONLY for an off-the-clock meal whose length is not stated. Whenever a duration is stated or implied by "NWA", set it false.
- hoursWorked:
  - Minimum call "(Nhr mini)" or "(Nmini)": compute actual hours from time range. If actual < N, use N as hoursWorked (before meal deduction). If actual ≥ N, use actual.
  - If "N+M" format (e.g. "8+2"): N regular + M overtime = N+M total, then apply meal deduction
  - Meal deduction: subtract mealMinutes/60 hours when mealOnClock is false; no deduction when mealOnClock is true (an on-the-clock meal is paid, not deducted)
  - Overtime pay modifiers: "(1.5 after 5)" = time-and-a-half (1.5x pay rate) kicks in after 5 hours. Put in notes as "OT: 1.5x after 5h". Do NOT affect hoursWorked.
  - "?" anywhere in the entry = uncertain/needs verification → append "(verify)" to notes
- venue: location/venue name (not a date, time, dollar amount, or emoji). Multi-word venues are common: "chase center backline", "bill graham civic center", "palace hotel", "moscone cesar"
- steward: person's name if present
- hourlyRate: dollar amount if present ("$55.72" → 55.72)

EXAMPLE 1 — minimum call, no meal:
  "3-14 chase center backline 10a-14:00 (5mini)"
  → date=2026-03-14, venue="chase center backline", startTime=10:00 AM, endTime=02:00 PM
    actual=4hrs < 5hr minimum → hoursWorked=5.0

EXAMPLE 2 — overnight minimum call:
  "3-14 chase center backline out 22:00-2:00am (5hr mini)"
  → date=2026-03-14, venue="chase center backline out", startTime=10:00 PM, endTime=02:00 AM
    actual=4hrs < 5hr minimum → hoursWorked=5.0

EXAMPLE 3 — walk away with N+M format:
  "moscone c Rein ratsep $55.72\n10-6-25\n8am = - (1hr walk away) 7p\n8+2\n445+ 167 = 612\n💰"
  → date=2025-10-06, venue="moscone c", steward="Rein ratsep", hourlyRate=55.72
    startTime=08:00 AM, endTime=07:00 PM, mealMinutes=60, mealOnClock=false
    hoursWorked = 8+2=10 minus 1hr walk away = 9.0

EXAMPLE 3b — walk away with NO stated length (ask, don't assume):
  "10-7-25 masonic 8a-6p WA"
  → date=2025-10-07, venue="masonic", startTime=08:00 AM, endTime=06:00 PM
    mealOnClock=false, mealMinutes=null, mealDurationUnknown=true
    hoursWorked=10.0 (the full span — nothing deducted, the length is unknown)

EXAMPLE 4 — split shift, explicit 30-min-off meal (MUST produce 2 entries, earlier first):
  "8.12.26 masonic 9a-2p and 10:30p-3am"
  → Entry 1: date=2026-08-12, venue="masonic", startTime=09:00 AM, endTime=02:00 PM
  → Entry 2: date=2026-08-12, venue="masonic", startTime=10:30 PM, endTime=03:00 AM

EXAMPLE 5 — non-codeword meal phrasing:
  "8.17.26 vivarium 1p-9:30p 1/2 hr off ?"
  → date=2026-08-17, venue="vivarium", startTime=01:00 PM, endTime=09:30 PM,
    mealMinutes=30, mealOnClock=false, notes="(verify)"

═══════════════════════════════
IF "events":
═══════════════════════════════
Extract every personal (non-work) entry you can find — one output entry per date it occurs on.
A recurring weekly class schedule ("Spin — Mon/Wed/Fri 6:00 AM") must be expanded into one entry
per actual calendar date within whatever date range is shown (a month calendar, a printed
schedule's date range, etc.) — never leave a recurrence unexpanded as a single entry.

For each entry extract:
- title: the name of the class/activity/appointment
- date: YYYY-MM-DD, inferring the year from context (today's date above) if not shown.
  Take dates from this list, never work out a day of the week yourself: ${ahead}
- weekday: the day name the source gives for it, as MON TUE WED THU FRI SAT SUN, or null if it shows none.
  A row labelled "THU" is THU, whatever date you put down.
- dateShown: true only if the source prints this entry's own calendar date (a dated list, a cell of a
  month grid). false for a weekly schedule of day names with no dates.
- startTime / endTime: "HH:MM AM/PM" if a time is shown, omit endTime if not given
- location: room/venue/address if shown
- notes: instructor name, anything else relevant

A weekly schedule with day names and no dates or date range (a class timetable poster): one entry
per class, on the next date of its day from today, with weekday filled in and dateShown false. The
app places them on the calendar by their weekday.

EXAMPLE — recurring gym schedule (month calendar, MUST expand every occurrence):
  "Spin with Alex — Mon/Wed/Fri 6:00 AM, month of March 2026"
  → One entry per Mon/Wed/Fri in March 2026: title="Spin with Alex", startTime=06:00 AM,
    notes="Instructor: Alex", one entry per date (e.g. 2026-03-02, 2026-03-04, 2026-03-06, ...)${toldType}`;

    const parsed = await callToolWithGateway(systemPrompt, userContent, {
      name: "import_data",
      description: "Return classified and parsed data",
      parameters: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["jobs", "income", "hours", "events"] },
          incomeKind: { type: ["string", "null"], enum: ["stub", "deposit", null] },
          jobs: {
            type: "array",
            items: {
              type: "object",
              properties: {
                jobNumber: { type: ["string", "null"] },
                date: { type: "string" },
                startTime: { type: ["string", "null"] },
                endTime: { type: ["string", "null"] },
                name: { type: "string" },
                client: { type: "string" },
                payrollCompany: { type: ["string", "null"] },
                local: { type: ["string", "null"] },
                venue: { type: "string" },
                hourlyRate: { type: ["number", "null"] },
                steward: { type: ["string", "null"] },
                parkingCost: { type: ["number", "null"] },
                status: { type: "string", enum: ["upcoming", "in-progress", "completed", "cancelled"] },
                notes: { type: ["string", "null"] },
                contract: { type: ["string", "null"] },
                role: { type: ["string", "null"] }
              },
              required: ["role", "contract", "jobNumber", "date", "startTime", "endTime", "name", "client", "payrollCompany", "local", "venue", "hourlyRate", "steward", "parkingCost", "status", "notes"],
              additionalProperties: false
            }
          },
          income: {
            type: "array",
            items: {
              type: "object",
              properties: {
                client: { type: "string" },
                description: { type: "string" },
                amount: { type: "number" },
                date: { type: "string" },
                status: { type: "string", enum: ["pending", "paid", "overdue"] }
              },
              required: ["client", "description", "amount", "date", "status"],
              additionalProperties: false
            }
          },
          hourUpdates: {
            type: "array",
            items: {
              type: "object",
              properties: {
                date: { type: "string" },
                startTime: { type: ["string", "null"] },
                endTime: { type: ["string", "null"] },
                hoursWorked: { type: ["number", "null"] },
                venue: { type: ["string", "null"] },
                steward: { type: ["string", "null"] },
                hourlyRate: { type: ["number", "null"] },
                mealMinutes: { type: ["number", "null"], enum: [0, 30, 45, 60, null] },
                mealOnClock: { type: ["boolean", "null"] },
                mealDurationUnknown: { type: ["boolean", "null"] },
                notes: { type: ["string", "null"] }
              },
              required: ["date", "startTime", "endTime", "hoursWorked", "venue", "steward", "hourlyRate", "mealMinutes", "mealOnClock", "mealDurationUnknown", "notes"],
              additionalProperties: false
            }
          },
          events: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                date: { type: "string" },
                startTime: { type: ["string", "null"] },
                endTime: { type: ["string", "null"] },
                location: { type: ["string", "null"] },
                notes: { type: ["string", "null"] },
                weekday: { type: ["string", "null"], enum: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN", null] },
                dateShown: { type: "boolean" }
              },
              required: ["title", "date", "startTime", "endTime", "location", "notes", "weekday", "dateShown"],
              additionalProperties: false
            }
          }
        },
        required: ["type", "incomeKind", "jobs", "income", "hourUpdates", "events"],
        additionalProperties: false
      }
    }, { model: chosenModel, reasoningEffort: chosenEffort as ReasoningEffort | undefined });

    if (!parsed.type) throw new Error("Failed to classify and parse");

    // A worked example copied back is not a shift: a blank picture once came
    // back as the example's two jobs (2026-12-08). The examples' numbers are
    // made up (year 2099), so a job carrying one that the input doesn't
    // contain is dropped.
    const EXAMPLE_JOBS = ["2099-0001", "2099-0002"];
    if (Array.isArray(parsed.jobs)) {
      parsed.jobs = parsed.jobs.filter((j: { jobNumber?: string | null }) =>
        !(j.jobNumber && EXAMPLE_JOBS.includes(j.jobNumber.trim()) && !(text ?? "").includes(j.jobNumber.trim())));
    }

    // The user said what this is, so the classification is not a question.
    // Guessing between a future offer and a note about hours already worked
    // is the one call this gets wrong often enough to matter, and it is the
    // one thing the person pasting always knows for certain.
    if (forceType && parsed.type !== forceType) {
      parsed.type = forceType;
    }

    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });

  } catch (err) {
    console.error("smart-import error:", err);
    const status = err instanceof GatewayError ? err.status : 500;
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Unknown error" }),
      { status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
