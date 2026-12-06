import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { callToolWithGateway, GatewayError, type GatewayToolDef, type UserPart } from "../_shared/lovable-ai.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { imageBase64, mimeType, type = "expense", jobs, text } = await req.json();
    // A pay stub pasted as text (owner, 2026-12-06): read like its picture.
    const pasted = typeof text === "string" && text.trim() ? text.trim().slice(0, 20000) : "";
    if (!imageBase64 && !pasted) throw new Error("No image provided");

    const isIncome = type === "income";
    const isTimesheet = type === "timesheet";
    const isPaystub = type === "paystub";
    // Every pay stub in one image: a payroll site's list of paychecks, a
    // screenshot of several stubs, a year's summary by pay period.
    const isPaystubs = type === "paystubs";

    const jobsList = jobs?.length
      ? `Available jobs to match against: ${jobs.map((j: { name: string; client: string }) => `"${j.name}" (client: ${j.client})`).join(", ")}`
      : "";

    // The model doesn't know what year it is, and left to itself it read a
    // check dated "10/23/26" as 2023-10-23. Every document type gets told.
    const today = new Date().toISOString().split("T")[0];
    // Pay stubs for an unemployment claim go back a year and a half: "recent"
    // turned a printed "10/06/25" into 2026. Their years are read as printed.
    const datesNote = isPaystubs
      ? `

DATES. Today is ${today}. These pay stubs can be up to two years old: read every year exactly as printed, and never change a printed year to make a date more recent. A two-digit year belongs to this century: "10/06/25" is 2025-10-06 and "05/18/26" is 2026-05-18. Read slashed or dashed US dates month first. When no year is printed, use the year that puts the date closest before today.`
      : `\n\nDATES. Today is ${today}. Documents you are shown are recent: dated within the last few months, never more than a few days in the future. A two-digit year belongs to this century: "10/23/26" is ${today.slice(0, 2)}26-10-23, never 2023. Read slashed or dashed US dates month first ("10/23/26" is October 23). When no year is printed, use the year that puts the date closest before today. Never use a year earlier than the one printed.`;

    // Learned from a Backstage Payroll stub the reader got wrong (owner,
    // 2026-12-06): "Total Units/Hrs" taken as hours though it added in the
    // vacation's dollar base, the rate missed, the net's digits swapped, the
    // payroll company dropped, and "PERIOD 7/14 WK" not understood. The app
    // checks these lines itself (src/lib/stubRead.ts).
    const stubLinesNote = `

READ EVERY LINE AS PRINTED. Copy each figure from its own row and column; never move a figure to another row, and never take one from the year-to-date (YTD) column.
- earnings: every earnings row of THIS check: label as printed ("Regular Earnings", "Vacation", "Double Time"), amount (this check), units (the Units / Hrs / Qty figure on that row, or null) and rate (the Rate figure on that row as a number: "36.3500" is 36.35, "0.0400" is 0.04; null if none).
- A row whose rate is a fraction below 1 is a PERCENTAGE: "0.0400" is 4%. Its units figure is the DOLLAR amount the percentage was taken of, never hours (Vacation 17.45, units 436.20, rate 0.0400 is 4% of $436.20).
- totalHours: add the units of the HOURLY rows only (Regular, Overtime, Double Time: units x rate = amount). A printed "Total Units/Hrs" that adds in a percentage row's dollar base is not hours: 4.00 + 436.20 + 4.00 = "444.20" is 8 hours.
- hourlyRate: the straight-time rate, from the Regular / Gross Wages row (36.35), never a double-time or percentage rate.
- deductions: every deduction of THIS check with label, amount (positive: "15.54-" is 15.54) and kind: "tax" (FIT, federal, SOC SEC, MEDI / Medicare, state SIT, SUI, SDI, city or local tax), "dues" (union dues, work dues, PAC, assessments) or "other". When the stub prints both a total and its parts (UNION DUES 20.42 on one side; PAC 4.54 and Union Dues 15.88 on the other), list the parts only.
- netPay: the NET EARNINGS / Net Pay of this check. Read it digit by digit: it equals the gross less every deduction.
- payrollCompany: the payroll service or employer of record that issued the check (Backstage Payroll Services, Entertainment Partners, Cast & Crew, ADP, Paychex), even when it is printed under "EMPLOYER". Null if none is printed.
- job: the show, event or production the check is for when printed (a line like "MLB ALL STAR GAME 2026 INV.2050834" is "MLB ALL STAR GAME 2026"), else null.
- weekOf: a period printed as one date and "WK" ("PERIOD 7/14 WK") is the week of that day: put that day here (YYYY-MM-DD). "PAY PERIOD Weekly" / "Biweekly" says how often, not which days. Never make up a start or end from it.`;

    const basePrompt = isPaystubs
      ? `You read pay stubs for an AV/entertainment technician who is filing for unemployment and needs, for every paycheck, who paid, the pay period, the hours and the gross pay.

The image may hold MANY paychecks: a payroll website's list of pay statements, a screenshot of several stubs, an earnings history table with one row per pay period, or a single stub. Return one entry per paycheck / pay period you can see. Read every row; do not stop at the first.

For each one:
- employer: the company that paid, as printed at the top of the stub, in its letterhead or its footer ("Hughston Engineering, Inc."). Never the employee's own name or address, and never the payroll service that printed it ("Powered by Intuit Payroll", ADP, Paychex, Gusto) unless no other company is named. A union payroll service (Backstage Payroll Services, Entertainment Partners, Cast & Crew) in the header with a production company printed elsewhere on the stub (often at the bottom): the production company is the employer and the service is its payrollCompany, never the employer. When the page belongs to one employer (its name in the header, a single company's payroll portal), use that name for every row.
- payPeriodStart / payPeriodEnd: THE MOST IMPORTANT FIELDS. The pay period it covers (YYYY-MM-DD each): the days the work was done, not the check or pay date. It is usually printed in the stub's header: "Pay Period: 05/18/26 - 05/24/26" is 2026-05-18 to 2026-05-24; also "Period Beginning / Period Ending", "Period: 10/06/25 to 10/12/25", "Week Ending 05/24/26". If only a period end or "week ending" is printed, put it in payPeriodEnd and null in payPeriodStart. Null for both when no period is printed; never work one out from the check date.
- checkDate: the pay date, printed as "Pay Date", "Check Date", "Pay Day", "Deposit Date" or "Advice Date" (YYYY-MM-DD). It is a different date from the pay period: keep them apart.
- totalHours: the hours paid on this paycheck, from the Qty / Hours / Units column of its earnings section ("Earnings and Hours", "Earnings"). Use that column's total: the unlabelled figure under the column on the earnings total row (for example "11:00" under "10:00" and "1:00"); without a total row, add the column's hour rows. A quantity written like a clock time is hours and minutes: "10:00" is 10 hours, "7:30" is 7.5, "0:45" is 0.75, "11:00" is 11. Never take a rate, an amount or a YTD figure as hours.
- grossPay: the gross pay for THIS paycheck: the "Current" (this period) column of the earnings section, at its total, the figure on the same row as the hours total (for example 601.78 on the row with 11:00). It includes every earnings row (regular, overtime, vacation, holiday). Never the YTD / year-to-date column, never net pay, never taxes, and never "Non-taxable company items" (H&W, pension, training fund), which aren't pay to the employee.
- netPay: "Net Pay" in the Current column (not YTD), if shown.
- hourlyRate: its straight-time hourly rate, if printed.
- hoursBreakdown: only if that paycheck itemizes hours by date (e.g. "10/27 10 ST, 11/3 12.5 OT"): one entry per date and hour type, with date (YYYY-MM-DD), hours and type (ST, OT or DT). Never spread a total over dates or assume 8-hour days: null when no dates are printed beside hours.
- weekBreakdown: only if that paycheck prints its hours or earnings week by week (a two-week stub with "Week 1 01/25-01/31 9.00 hrs $559.74" and "Week 2 ...", "W/E 01/31: 9.00", or an earnings line per week): one entry per week with start (its first day, YYYY-MM-DD, or null), end (its last day, YYYY-MM-DD), hours and gross for that week (null when not printed). These are the weeks the work was done, which the person needs for an unemployment claim. Never split a total into weeks yourself: null when no per-week figures are printed.

Rules:
- One entry per paycheck. Its earnings lines (Regular, Overtime, Vacation...) are parts of it, never entries of their own.
- Skip year-to-date (YTD) columns and any totals row that adds several paychecks together.
- Never list the same paycheck twice, even if it shows twice on the page. But two different checks can cover the same pay period (different check numbers or pay dates): list each of them.
- Read the dates exactly as printed, month first ("05/18/26" is May 18, 2026), and keep each check's own dates; never copy one check's dates onto another.
- Use null for anything not legible or not shown. Do not guess or estimate.`
      : isPaystub
      ? `You are a pay stub parser for an AV/entertainment industry technician. Analyze the uploaded pay stub or check-stub image and extract its full structured breakdown — this is used to verify calculated pay against what was actually paid, so accuracy on the dollar figures matters more than completeness of any narrative text.

Extract:
- employer: the paying company/payroll agency name as printed, in full ("Palace of the Fine Arts League Inc"), usually by the company code at the top. Never the employee's own name and address (the person the stub is made out to, often in bigger type), and never the payroll service that printed it (ADP, Paychex, Gusto) unless no other company is named.
- payPeriodStart / payPeriodEnd: the pay period date range (YYYY-MM-DD each), not the check/deposit date
- checkDate: the check / pay date printed on it (YYYY-MM-DD), often at the top beside the check number ("08-05-26")
- totalHours: total hours paid this stub (see READ EVERY LINE below)
- hoursBreakdown: if the stub itemizes hours by date and type (ST/OT/DT — straight/overtime/double time), one entry per date+type with date (YYYY-MM-DD), hours, and type. Omit if the stub doesn't break hours down this way.
- hourlyRate: the base hourly rate, if shown
- grossPay: gross earnings before any deductions
- duesAmount: every union deduction together (dues, PAC, assessments), counted once
- taxAmount: total tax withheld (combine federal/state/local/FICA if separately listed into one number), if shown
- vacationAmount: vacation/fringe pay, if separately listed as an addition
- holidayAmount: holiday pay this paycheck: the current-period amount on the earnings row(s) labelled "Holiday", "HOL", "Holiday Pay", "Holiday Premium" or "Hol Prem", summed if there are several. Null when the stub has no holiday row. Never the year-to-date column.
- holidayHours: the hours on those holiday rows, if shown; null otherwise
- otherDeductions: anything deducted that isn't dues or tax (e.g. benefits, garnishment), summed into one number, if any
- netPay: the actual take-home/deposited amount

Use null for any field not legible or not present on this stub — do not guess or estimate a value that isn't actually shown.`
      : isTimesheet
      ? `You are a timesheet and work note parser for an AV technician. Analyze the uploaded image of handwritten notes, timesheets, call sheets, or schedules. Extract every work session/entry you can find. For each entry extract: date (YYYY-MM-DD), hours worked (as a number), client name, job/project name, description of work done, startTime (clock-in, e.g. "08:00 AM"), endTime (clock-out/wrap, e.g. "05:00 PM"), venue or location name, steward name if written, hourly rate if visible (default 0), and mealPenalties (number of meal penalties, default 0). IMPORTANT RULES: 1) A one-hour "walk away" (meal break, lunch break) is OFF THE CLOCK — subtract it from total hours. 2) A "meal penalty" or "MP" noted means the crew was not broken for a meal on time — count each as a meal penalty (each = 1 hour at straight rate, added to pay). If you see "MP" or "meal penalty" on the timesheet, set mealPenalties accordingly. These notes are often used to match against a pre-loaded job offer — pay attention to location, steward, and date as they are the key identifiers. ${jobsList} If you can't determine the date, use today's date ${new Date().toISOString().split("T")[0]}.`
      : isIncome
      ? `You are a financial document parser specializing in bank statements, invoices, and pay stub / payment notification emails. Extract all incoming payments/deposits/credits you can identify. For each transaction extract: client (who paid), description, amount (as a positive number), date (as YYYY-MM-DD), and invoiceNumber (if visible).

WHO PAID. client is who paid: on a pay stub, the company printed by the company code or letterhead, in full ("Palace of the Fine Arts League Inc"); on a check, the company the check is drawn by. Never the employee's own name and address (the person the stub or check is made out to, often in the biggest type on the page), and never the payroll service that printed it (ADP, Paychex, Gusto) unless no other company is named.

ONE PAY STUB IS ONE TRANSACTION. A pay stub, earnings statement or payroll advice represents a single paycheck, even when it lists several earnings rows (e.g. "Regular Pay", "Overtime", "Double Time", "Vacation Pay", "Holiday", "L16 Vac Pay"). Those rows are components of that one paycheck — never emit a separate transaction per earnings row. Emit exactly ONE transaction, and set its amount to the NET PAY (the take-home figure, usually labelled "Net Pay", "Net Check" or "Direct Deposit") — never the gross, never a subtotal, never an individual earnings row. Return multiple transactions only when the document genuinely shows separate payments, such as several distinct deposits on a bank statement.

A STUB AND ITS CHECK ARE ONE PAYMENT. Photos often show a pay stub together with the paper check it came with — the check still attached, laid beside it, or printed on the same sheet as a check stub. That is one paycheck seen twice: the check is how the stub's net pay was paid. Emit exactly ONE transaction for the pair, with the net pay as its amount (which is also the check amount) — never one for the stub and another for the check. Use the check date if it is printed, else the pay date on the stub.

PAYMENT NOTE DATE/HOURS BREAKDOWN — payroll payment notes and stubs often itemize the hours covered by that one payment per date, e.g. "8/16 8 ST 1 OT, 8/17 8 ST, 8/18 8 ST" (ST = straight/standard time, OT = overtime, DT = double time). When you see this pattern, extract a "breakdown" array on that transaction: one entry per date+hour-type pair found, with date (YYYY-MM-DD, inferring the year from the payment date if not given), hours (the number), and type ("ST", "OT", or "DT"). This is the single most useful signal for matching a payment to the exact shifts it covers, so extract it whenever present — do not skip it just because the transaction already has other fields filled in.

NEVER INVENT THE BREAKDOWN. Only include an entry when a specific calendar date is printed next to specific hours on the document. If the document shows only period totals (e.g. "Regular Pay 24.00 hours" for a week, with no per-day rows), you must omit the breakdown field entirely — do NOT split, distribute, spread or infer a total across dates, and do not assume standard 8-hour days. A fabricated date/hours split is far worse than no breakdown at all, because it silently mis-matches a payment to the wrong shifts. When in doubt, omit.

WHAT KIND OF DOCUMENT. Set "kind" on each transaction to what the image actually is:
- "stub": a pay stub / earnings statement. It shows earnings (hours, rate, gross) and deductions such as taxes and dues, with a net pay.
- "check": a paper or printed check: payee, amount in words and figures, a check number, a signature line. A check photographed with its stub is still "stub" (one payment, the stub tells more).
- "deposit": a bank app or bank statement screenshot showing a net amount deposited into an account, with no earnings or deductions breakdown. A payroll company's ACH deposit ("ODEUM LABOR SERV PAYROLL", "DIRECT DEP") is a deposit.
- "statement": a bank statement page listing many transactions, when the line itself doesn't say more.
- "invoice": an invoice or a payment notice for one.

BANK DEPOSIT NAMES STAY WHOLE. On a deposit, the bank prints the payer as one line ("ODEUM LABOR SERV PAYROLL", "TALENT FUND LLC PAYROLL"). Put that whole line in client, exactly as printed; do not split part of it off into description. Use "Bank deposit" as the description unless the bank shows a memo of its own.

PAY PERIOD. A pay stub usually prints the pay period it covers ("Pay period 10/26/2026 - 11/01/2026", "Period ending 11/01/2026"). Put its first and last days in payPeriodStart and payPeriodEnd. They are the days the work was done, not the check date. Use null for both when no period is printed; never work one out from the check date.

If you can't determine the date, use today's date. Return ONLY valid JSON.`
      : `You are a financial document parser specializing in bank statements and receipts. Extract all transactions/line items you can identify. For each transaction extract: description, amount (as a number), date (as YYYY-MM-DD), and category. Categories should be one of: Travel, Gear Rental, Consumables, Fuel, Meals, Lodging, Labor, Insurance, Software, Tools, Entertainment, Medical, Rent, IATSE Union Dues, Other. If you can't determine the category, use "Other". If you can't determine the date, use today's date. Return ONLY valid JSON.`;
    // A stub photographed sideways read as "Fun Arts League Inc" with the
    // wrong pay period (Palace of Fine Arts, Dec 2026); the app asks for it
    // upright, and the model is told to read it the way its words run.
    const turnedNote = isPaystubs || isPaystub || isIncome
      ? `\n\nTURNED PHOTOS. The photo may be sideways or upside down. Read it the way its words run, and read the company name, dates and amounts letter by letter rather than guessing; use null for what you can't read.`
      : "";
    const systemPrompt = basePrompt + ((isPaystubs || isPaystub) ? stubLinesNote : "") + datesNote + turnedNote;

    const userPrompt = isPaystubs
      ? "List every paycheck / pay period in this image: employer, pay period start and end (the days worked: the most important), pay date, total hours (the Qty column's total, H:MM read as hours), gross pay (the Current column's earnings total, on the same row as the hours total) and net pay for each, and its day-by-day or week-by-week hours and earnings when it prints them; every earnings row (units and rate as printed) and every deduction of each check; its payroll company, job and any 'WK' period. Skip year-to-date figures and rows that add several paychecks together."
      : isPaystub
      ? "Extract the full structured breakdown from this pay stub image: employer, payroll company, job, pay period or WK period, check date, every earnings row (units and rate as printed) and every deduction of this check, hours, rate, gross, dues, tax, vacation, and net pay."
      : isTimesheet
      ? "Extract all work sessions/time entries from this handwritten note, timesheet, call sheet, or schedule image. Calculate hours from any clock-in/clock-out times. Return structured time entries."
      : isIncome
      ? "Extract all income/payment/deposit transactions from this bank statement, invoice, or pay stub/payment notification image. If this is a pay stub or earnings statement, return exactly ONE transaction whose amount is the net (take-home) pay — not one per earnings row and not the gross. A pay stub shown with its check is still ONE transaction. Return a JSON array of objects with fields: client, description, amount, date, invoiceNumber, and breakdown (per-date ST/OT/DT hours) if the payment note itemizes which dates/hours it covers."
      : "Extract all expense transactions from this bank statement or receipt image. Return a JSON array of objects with fields: description, amount, date, category.";

    const toolDef: GatewayToolDef = isPaystubs
      ? {
          name: "extract_paystubs",
          parameters: {
            type: "object",
            properties: {
              stubs: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    employer: { type: ["string", "null"] },
                    payPeriodStart: { type: ["string", "null"], description: "YYYY-MM-DD" },
                    payPeriodEnd: { type: ["string", "null"], description: "YYYY-MM-DD" },
                    checkDate: { type: ["string", "null"], description: "YYYY-MM-DD" },
                    totalHours: { type: ["number", "null"] },
                    grossPay: { type: ["number", "null"] },
                    netPay: { type: ["number", "null"] },
                    hourlyRate: { type: ["number", "null"] },
                    payrollCompany: { type: ["string", "null"], description: "The payroll service / employer of record that issued the check." },
                    job: { type: ["string", "null"], description: "The show, event or production printed on it." },
                    weekOf: { type: ["string", "null"], description: "YYYY-MM-DD: the day in a 'PERIOD 7/14 WK' label." },
                    earnings: {
                      type: ["array", "null"],
                      items: {
                        type: "object",
                        properties: {
                          label: { type: "string" },
                          amount: { type: "number" },
                          units: { type: ["number", "null"] },
                          rate: { type: ["number", "null"] },
                        },
                        required: ["label", "amount", "units", "rate"],
                        additionalProperties: false,
                      },
                    },
                    deductions: {
                      type: ["array", "null"],
                      items: {
                        type: "object",
                        properties: {
                          label: { type: "string" },
                          amount: { type: "number" },
                          kind: { type: "string", enum: ["tax", "dues", "other"] },
                        },
                        required: ["label", "amount", "kind"],
                        additionalProperties: false,
                      },
                    },
                    hoursBreakdown: {
                      type: ["array", "null"],
                      items: {
                        type: "object",
                        properties: {
                          date: { type: "string", description: "YYYY-MM-DD" },
                          hours: { type: "number" },
                          type: { type: "string", enum: ["ST", "OT", "DT"] },
                        },
                        required: ["date", "hours", "type"],
                        additionalProperties: false,
                      },
                    },
                    weekBreakdown: {
                      type: ["array", "null"],
                      items: {
                        type: "object",
                        properties: {
                          start: { type: ["string", "null"], description: "YYYY-MM-DD" },
                          end: { type: "string", description: "YYYY-MM-DD, the week's last day" },
                          hours: { type: ["number", "null"] },
                          gross: { type: ["number", "null"] },
                        },
                        required: ["start", "end", "hours", "gross"],
                        additionalProperties: false,
                      },
                    },
                  },
                  required: ["employer", "payPeriodStart", "payPeriodEnd", "checkDate", "totalHours", "grossPay", "netPay", "hourlyRate", "payrollCompany", "job", "weekOf", "earnings", "deductions", "hoursBreakdown", "weekBreakdown"],
                  additionalProperties: false,
                },
              },
            },
            required: ["stubs"],
            additionalProperties: false,
          },
        }
      : isPaystub
      ? {
          name: "extract_paystub",
          description: "Extract the structured pay breakdown from a pay stub image",
          parameters: {
            type: "object",
            properties: {
              employer: { type: ["string", "null"] },
              payPeriodStart: { type: ["string", "null"], description: "YYYY-MM-DD" },
              payPeriodEnd: { type: ["string", "null"], description: "YYYY-MM-DD" },
              checkDate: { type: ["string", "null"], description: "YYYY-MM-DD" },
              payrollCompany: { type: ["string", "null"], description: "The payroll service / employer of record that issued the check." },
              job: { type: ["string", "null"], description: "The show, event or production printed on it." },
              weekOf: { type: ["string", "null"], description: "YYYY-MM-DD: the day in a 'PERIOD 7/14 WK' label." },
              earnings: {
                type: ["array", "null"],
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string" },
                    amount: { type: "number" },
                    units: { type: ["number", "null"] },
                    rate: { type: ["number", "null"] },
                  },
                  required: ["label", "amount", "units", "rate"],
                  additionalProperties: false,
                },
              },
              deductions: {
                type: ["array", "null"],
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string" },
                    amount: { type: "number" },
                    kind: { type: "string", enum: ["tax", "dues", "other"] },
                  },
                  required: ["label", "amount", "kind"],
                  additionalProperties: false,
                },
              },
              totalHours: { type: ["number", "null"] },
              hoursBreakdown: {
                type: ["array", "null"],
                description: "Per-date/type hours if the stub itemizes them (ST/OT/DT). Null if only a single total is shown.",
                items: {
                  type: "object",
                  properties: {
                    date: { type: "string", description: "YYYY-MM-DD format" },
                    hours: { type: "number" },
                    type: { type: "string", enum: ["ST", "OT", "DT"] },
                  },
                  required: ["date", "hours", "type"],
                  additionalProperties: false,
                },
              },
              hourlyRate: { type: ["number", "null"] },
              grossPay: { type: ["number", "null"] },
              duesAmount: { type: ["number", "null"] },
              taxAmount: { type: ["number", "null"] },
              vacationAmount: { type: ["number", "null"] },
              holidayAmount: { type: ["number", "null"], description: "Current-period holiday pay (Holiday / HOL / Holiday Premium rows). Null when there's no holiday row." },
              holidayHours: { type: ["number", "null"], description: "Hours on the holiday rows, if shown." },
              otherDeductions: { type: ["number", "null"] },
              netPay: { type: ["number", "null"] },
            },
            required: ["employer", "payPeriodStart", "payPeriodEnd", "checkDate", "payrollCompany", "job", "weekOf", "earnings", "deductions", "totalHours", "hoursBreakdown", "hourlyRate", "grossPay", "duesAmount", "taxAmount", "vacationAmount", "holidayAmount", "holidayHours", "otherDeductions", "netPay"],
            additionalProperties: false,
          },
        }
      : isTimesheet
      ? {
          name: "extract_time_entries",
          description: "Extract time/work entries from a timesheet, note, or schedule image",
          parameters: {
            type: "object",
            properties: {
              entries: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    date: { type: "string", description: "YYYY-MM-DD format" },
                    hours: { type: "number", description: "Hours worked (after subtracting walk-away breaks)" },
                    startTime: { type: ["string", "null"], description: "Clock-in / call time in HH:MM AM/PM format, null if not found" },
                    endTime: { type: ["string", "null"], description: "Clock-out / wrap time in HH:MM AM/PM format, null if not found" },
                    client: { type: "string", description: "Client or company name" },
                    jobName: { type: ["string", "null"], description: "Job or project name" },
                    venue: { type: ["string", "null"], description: "Location or venue name, null if not found" },
                    steward: { type: ["string", "null"], description: "Steward or supervisor name if written, null if not found" },
                    description: { type: "string", description: "Description of work done" },
                    rate: { type: ["number", "null"], description: "Hourly rate if visible, null otherwise" },
                    mealPenalties: { type: ["number", "null"], description: "Number of meal penalties (MP), null if none" },
                  },
                  required: ["date", "hours", "startTime", "endTime", "client", "jobName", "venue", "steward", "description", "rate", "mealPenalties"],
                  additionalProperties: false,
                },
              },
            },
            required: ["entries"],
            additionalProperties: false,
          },
        }
      : isIncome
      ? {
          name: "extract_income",
          description: "Extract income/payment transactions from a bank statement or invoice",
          parameters: {
            type: "object",
            properties: {
              transactions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    client: { type: "string" },
                    description: { type: "string" },
                    amount: { type: "number" },
                    date: { type: "string", description: "YYYY-MM-DD format" },
                    invoiceNumber: { type: ["string", "null"] },
                    payPeriodStart: { type: ["string", "null"], description: "First day of the pay period the stub covers, YYYY-MM-DD. Null if none is printed." },
                    payPeriodEnd: { type: ["string", "null"], description: "Last day of the pay period the stub covers, YYYY-MM-DD. Null if none is printed." },
                    kind: { type: "string", enum: ["stub", "check", "deposit", "statement", "invoice"], description: "What the image is: a pay stub (earnings and deductions), a check, a bank deposit (net amount landing in the bank), a bank statement, or an invoice." },
                    grossPay: { type: ["number", "null"], description: "Pay stubs only: the GROSS pay for this paycheck, before any deductions: the Current (this period) column's earnings total, on the row with the hours total. Never the net pay (that is amount), never year-to-date. Null for a check, deposit, statement or invoice, or when no gross is printed." },
                    breakdown: {
                      type: ["array", "null"],
                      description: "Per-date hours breakdown from a payment note, e.g. '8/16 8 ST 1 OT' -> two entries for 2026-08-16. Null if the payment note doesn't itemize dates/hours.",
                      items: {
                        type: "object",
                        properties: {
                          date: { type: "string", description: "YYYY-MM-DD format" },
                          hours: { type: "number" },
                          type: { type: "string", enum: ["ST", "OT", "DT"] },
                        },
                        required: ["date", "hours", "type"],
                        additionalProperties: false,
                      },
                    },
                  },
                  required: ["client", "description", "amount", "date", "invoiceNumber", "payPeriodStart", "payPeriodEnd", "kind", "grossPay", "breakdown"],
                  additionalProperties: false,
                },
              },
            },
            required: ["transactions"],
            additionalProperties: false,
          },
        }
      : {
          name: "extract_expenses",
          description: "Extract expense transactions from a bank statement or receipt",
          parameters: {
            type: "object",
            properties: {
              transactions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    description: { type: "string" },
                    amount: { type: "number" },
                    date: { type: "string", description: "YYYY-MM-DD format" },
                    category: {
                      type: "string",
                      enum: ["Travel", "Gear Rental", "Consumables", "Fuel", "Meals", "Lodging", "Labor", "Insurance", "Software", "Tools", "Entertainment", "Medical", "Rent", "IATSE Union Dues", "Other"],
                    },
                  },
                  required: ["description", "amount", "date", "category"],
                  additionalProperties: false,
                },
              },
            },
            required: ["transactions"],
            additionalProperties: false,
          },
        };

    const userContent: UserPart[] = [
      { type: "input_text", text: userPrompt },
      imageBase64
        ? { type: "input_image", image_url: `data:${mimeType || "image/jpeg"};base64,${imageBase64}` }
        : { type: "input_text", text: `The pay stub, pasted as text. Its columns may have lost their spacing: read each row's label, units, rate and amount in order.

${pasted}` },
    ];

    const result = await callToolWithGateway(systemPrompt, userContent, toolDef);

    const responseBody = isPaystubs
      ? { paystubs: result.stubs ?? [] }
      : isPaystub
      ? { paystub: result }
      : isTimesheet
      ? { entries: result.entries ?? [] }
      : { transactions: result.transactions ?? [] };
    return new Response(JSON.stringify(responseBody), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("parse-statement error:", e);
    if (e instanceof GatewayError) {
      if (e.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limit exceeded. Please try again in a moment." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (e.status === 402) {
        return new Response(JSON.stringify({ error: "AI credits exhausted. Please add funds." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: e instanceof GatewayError ? e.status : 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
