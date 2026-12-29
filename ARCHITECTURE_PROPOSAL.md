# Bayport Breakers Platform — Architecture Proposal

**To:** Team Leadership & Platform Co-Founder  
**From:** Lead Engineer  

---

## 1. Diagnose

### Problem 1: Morning pacing numbers were a day old, and nobody noticed until a VP asked
- **Root cause:** Three design choices hide overnight failures. Jobs run on fixed clock times and skip themselves if the prior step hasn't finished. If a job skips or fails **twice in a row, Snowflake pauses it** until someone manually restarts it. Our alerts only fire on *crashes*—not on skipped, paused, or overdue jobs. Because our cache stores results by the last completed run rather than today's date, the pacing app kept serving yesterday's numbers quickly with zero errors.
- **Check first:** Inspect Snowflake's job history for those December mornings for skipped or paused tasks, and compare the vendor's file delivery times against when our app's "last updated" stamp moved. That immediately separates late vendor drops from internal overnight delays.

### Problem 2: Monday morning pages take over a minute to load—and sometimes error out
- **Root cause:** Everything shares one small Snowflake engine, creating a Monday traffic jam. That single engine handles the 7:30 AM refresh, a nearly 2-hour overnight segment build (10,000 one-by-one queries), 115 analyst reports, cache warmers, and all 50 sellers opening the app at 8 AM. Worse, when the 7:30 AM refresh completes, it clears the whole cache right as the sales team logs in. Dozens of live screens suddenly hit Snowflake together, wait in line behind morning jobs, hit the 30-second query cutoff, and leave sellers facing spinners or errors.
- **Check first:** Check Snowflake's query logs for Monday 7:30–9:30 AM to compare time spent *waiting in line* versus running, lined up against the 7:30 AM refresh and cache-miss logs.

---

## 2. Decide — First 90 Days

Both options below respect all five constraints: **no bigger Snowflake bill this season**, **~6-week IT approval for new Azure services**, **zero morning downtime**, **a 2-person team**, and **fan data staying inside approved systems**. In either option, we submit Day-1 IT requests for Key Vault, managed app sign-ins, in-house Azure AI, and a Production environment so approvals clear while we ship early wins on existing services.

### Pathway A (Recommended): Fix Visibility, Unclog Snowflake & Retire the VM
1. **Days 1–25 — Make freshness visible & close the AI privacy leak:** Alert on missed 7:45 AM refreshes, skipped/paused Snowflake jobs, and VM copy failures; add a *"Data updated as of..."* badge to every app. Immediately restrict the chat assistant to anonymous summary numbers until IT approves in-house Azure AI. *Success:* Zero silent stale mornings (alerts within 15 min); zero personal fan records leaving approved systems.
2. **Days 20–55 — Unclog Monday mornings & speed up segments:** Rewrite the 10,000-query segment build (90–117 min) into bulk queries (>70% faster). Pre-warm top Monday screens in the background *before* switching users to new numbers, move the 115 analyst jobs out of 7:00–9:30 AM, and chain overnight jobs step-by-step instead of fixed clocks. *Success:* Monday 8:00–9:30 AM loads < 2s with zero timeouts; segments finish < 30 min; Snowflake queue time down > 80%.
3. **Days 50–90 — Retire the Linux VM & stop afternoon email mistakes:** Move the remaining partnerships screens onto Snowflake and shut down the VM (eliminating the IP-allowlist outage risk, 2:00 AM copy load, and nightly table swaps). Gate merges on passing CI, adopt Key Vault/managed sign-ins once approved, and check live rep updates ("not interested") right before sending emails or texts. *Success:* VM retired with zero regressions, 100% CI-gated merges, and rep opt-outs respected within 15 min.

### Pathway B (Alternative): Shield Sellers on Azure SQL First
1. **Days 1–30 — Move hot app reads to Azure SQL & close the AI privacy leak:** Serve core pacing and sales screens from small precomputed tables in Azure SQL (already paid for and fast), freeing the small Snowflake engine for overnight jobs and analysts. Restrict the chat assistant to summary views immediately. *Success:* Monday morning pages load < 2s regardless of Snowflake load; zero personal fan records sent externally.
2. **Days 30–60 — Fix overnight reliability & alerting:** Add 7:45 AM freshness and paused-job alerts, switch fixed clocks to step-by-step chains, and rewrite the 10,000-query segment build into bulk queries. *Success:* Zero silent stale mornings; all segments finish < 30 min.
3. **Days 60–90 — Replace the Linux VM with a lean sync job & live send checks:** Shut down the VM and replace its 200-table copy with a small Container Apps job syncing only the ~15–20 serving tables, enforce CI merge gates, and check live rep dispositions before sending emails or texts. *Success:* VM retired, zero manual deploys, and afternoon opt-outs respected within 15 min.

### Pros & Cons Comparison

| | Pathway A: Unclog Snowflake & Converge *(Recommended)* | Pathway B: Shield Sellers on Azure SQL First |
|---|---|---|
| **Pros** | • Converges onto **one** analytical source of truth (no permanent sync to maintain).<br>• Stops silent stale mornings first (lowest risk to executive trust).<br>• Simpler long-term footprint for a 2-person team. | • Fastest relief for Monday-morning speed—completely isolates sellers from analyst queries.<br>• No need to rewrite partnerships screens off Azure SQL.<br>• Smaller upfront change to Snowflake caching logic. |
| **Cons** | • App reads still share Snowflake with analysts until next season's budget adds separate compute.<br>• Requires migrating the remaining partnerships screens before retiring the VM. | • Permanently keeps two data stores in sync (even with a smaller ~15–20 table sync job).<br>• Delays freshness/paused-job alerts until Month 2.<br>• Still relies on Azure SQL sizing as app queries grow. |

### What we are choosing NOT to do (First 90 Days, Either Pathway)
- **Not rewriting 450 working Snowflake scripts into a new tool (like dbt):** Too much migration risk for two people when targeted fixes solve the real pain.
- **Not splitting the single web app into 8 separate projects:** One build with 4-minute deploys keeps a small team moving fast.
- **Not chasing real-time box-office sync yet:** The 4–6 hour lag lives upstream with the ticketing provider; label inventory freshness honestly now and negotiate faster drops next year.
- **Not blocking early work on IT approvals:** Days 1–60 need zero new Azure services.

---

## 3. Target — Next 12 Months

Once IT approvals and next season's budget open, we converge on a simpler, production-hardened platform with separate Dev/Prod environments, automated setup, and in-house AI:

```mermaid
flowchart LR
    subgraph Sources["Upstream Data"]
        PROV["Ticketing, CRM & Email Provider (Daily + Intraday Drops)"]
        ADS["Paid-Media Platforms (Meta, Google, TikTok)"]
    end

    subgraph SF["Snowflake (Analytics & Segments)"]
        PIPE["Step-by-Step Pipelines & Fast Bulk Segments"]
        MARTS["Clean Reporting Tables & Stable Fan Profiles"]
        ANL["Analyst Reports (Separate Compute Next Season)"]
        PIPE --> MARTS
    end

    subgraph AZ["Azure Production Environment (Managed Security & Automated Deploys)"]
        APP["Single Web App (8 Role Apps) + Shared Tool Layer"]
        AI["In-House Azure AI (Fan Data Never Leaves Azure)"]
        SQL[("Azure SQL: Rep Updates, Live Suppressions & Pre-Warmed Cache")]
        JOBS["Background Jobs: Cache Pre-Warmers, 15-Min Sync & Outbound Sends"]
        MON["Freshness & Job Health Alerts"]
    end

    subgraph Out["Sales & Marketing Tools"]
        OUT["Email, SMS & CRM (Signed-In Rep Access)"]
    end

    PROV --> PIPE
    ADS --> PIPE
    MARTS -->|"Fast Reads (Pre-Warmed Cache)"| APP
    APP <--> SQL
    APP <--> AI
    JOBS <--> SQL
    JOBS -->|"15-Min Sync"| MARTS
    JOBS -->|"Checks Opt-Outs & Rep Updates Before Sending"| OUT
    APP -->|"Rep CRM Updates"| OUT
    PIPE -.-> MON
    JOBS -.-> MON
```

### What We Remove
1. **The Linux VM and 200-table nightly copy** (brittle IP allowlist, manual deploys, and nightly table-swap rebuilds).
2. **Fixed-clock overnight schedules that silently skip and pause**, replaced by step-by-step chains with deadline alerts.
3. **The 10,000-query segment builder**, replaced by fast bulk queries.
4. **Shared database passwords and `.env` secret files**, replaced by per-app managed sign-ins and Key Vault.
5. **Outside AI calls carrying raw fan records**, replaced by in-house Azure AI and privacy-safe summary views.
6. **Production running inside a Development subscription with manual scripts**, replaced by separate Dev/Prod environments and repeatable automated setup.

---

## 4. Keep — One Thing That Should Stay

**Keep the shared Tool Layer**—the single controlled front door used by the web apps, chat assistant, MCP server, and campaign agent.

**Why:** Every action passes through one place that verifies user permissions, checks inputs, enforces timeouts, writes an audit log that prevents duplicate sends, and **requires a real person to approve any email or text before it goes out**. For a two-person team building fast with AI tools, this is our strongest safety net: the founder can prototype quickly without duplicating rules or risking an accidental blast to fans.
