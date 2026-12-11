# AgentShield — Project Budget & Resource Plan

> **Core Target:** **₹0 additional software and cloud hosting expenditure.**  
> **Hardware Status:** Physical hardware allowance is scoped for target ESP32/MQTT prototyping; actual purchases and pricing depend on local electronics availability.

---

## 1. Software, Cloud & Tooling Expenditure (Target: ₹0)

| Item | Purpose | Licensing / Account Basis | Additional Spend |
| :--- | :--- | :--- | :--- |
| **React 19 + Vite + TypeScript + Tailwind v4** | Hybrid Monochrome Governance Console (`frontend/`) | MIT / Open-Source | **₹0** |
| **Node.js 24 + Fastify 5.12.8 + `node:sqlite`** | Contract-compatible local governance server (`mock-server/`) | MIT / Open-Source | **₹0** |
| **Python 3.10+ (Standard Library)** | CLI governance agent (`agent/`) — zero paid packages | PSF / Built-in | **₹0** |
| **Java 21 + Spring Boot + PostgreSQL** | Target enterprise backend (`backend/`, reserved for Dev 2) | Apache 2.0 / PostgreSQL | **₹0** |
| **Redocly CLI (`@redocly/cli@2.89.0`)** | OpenAPI `3.0.3` specification linting (`docs/openapi.yaml`) | MIT / Open-Source | **₹0** |
| **Git & GitHub (`RohitM2005/AgentShield`)** | Version control & branch workflow | Free Private Repository | **₹0** |
| **ChatGPT Plus & Claude Free** | Target external MCP host clients | Existing personal accounts (no new upgrade budgeted) | **₹0** |
| **Hosting & Custom Domain** | Local execution + ephemeral encrypted HTTPS tunnel for MCP tests | No VPS or domain purchase required for immediate submission | **₹0** |
| **Total Software & Hosting** | | | **₹0** |

---

## 2. Target Hardware Allowance (ESP32 & Offline Fire Safety Rig)

*Note: Physical appliance control and independent offline fire safety are currently architectural targets. The allowance below covers low-cost educational prototyping hardware (~₹1,200–₹2,500 indicative range; subject to local vendor pricing and availability; never treated as purchased unless receipts exist).*

| Component | Role in Hardware Architecture | Indicative Price Range (INR) |
| :--- | :--- | :--- |
| **ESP32-WROOM-32 DevKit Board** | Wi-Fi microcontroller subscribing to signed/governed MQTT topics | ₹350 – ₹600 |
| **2-Channel 5V Optocoupler Relay Module** | Switches low-voltage demo loads (Relay 1 Lighting `ALLOW`; Relay 2 Appliance `HUMAN_APPROVAL`) | ₹150 – ₹250 |
| **Independent Smoke / Flame / Gas Sensor Module (e.g., MQ-2 / IR Flame)** | Air-gapped local fire detection input (zero AI / internet dependency) | ₹120 – ₹250 |
| **Local Hardware Cutoff / Comparator + Active Buzzer + Status LEDs** | Offline hardware latch / alarm that cuts power safely without Wi-Fi or server | ₹150 – ₹300 |
| **Demo Low-Voltage DC Loads (LED Strip / 5V Fan), Breadboard, Jumper Wires & 5V Supply** | Safe low-voltage tabletop demonstration loads (no bare mains wiring required on bench) | ₹430 – ₹1,100 |
| **Estimated Prototype Hardware Allowance** | | **₹1,200 – ₹2,500** |

---

## 3. Financial Risk Controls

1. **Zero Cloud Bill Surprise:** Keeping local Fastify/Spring Boot services on `127.0.0.1` avoids metered cloud VM, managed RDS, and DNS renewal charges.
2. **Low-Voltage Bench Safety:** Using 5V/12V DC bench demonstration loads eliminates mains-voltage electrical hazards and reduces component replacement cost.
3. **No Paid SaaS Lock-In:** Neither the governance gateway nor the React console depends on proprietary cloud auth SaaS or paid LLM inference APIs for core deterministic validation.
