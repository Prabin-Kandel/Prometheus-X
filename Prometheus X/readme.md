# PROMETHEUS X
### Wildfire Monitoring and Early Warning System

**Early Detection. Timely Response.**

Prometheus X is an environmental monitoring and wildfire early-warning platform designed to collect, organize, analyze, and present field data to support the identification of fire-prone environmental conditions.

The platform connects hardware monitoring stations with a centralized web application, allowing authorized personnel to monitor environmental measurements, review historical records, assess fire-risk levels, and manage monitoring infrastructure.

---

## 1. Project Overview

Wildfires can cause significant damage to forests, ecosystems, communities, and natural resources. Timely environmental information can help responsible authorities identify potentially dangerous conditions and make informed decisions.

Prometheus X aims to address this challenge through a connected monitoring platform that combines hardware-based environmental data collection with a web-based monitoring and management system.

The platform is organized into three primary access levels:

- **Public:** General project information and access requests.
- **Authorized:** Environmental monitoring, analysis, historical data, and reporting.
- **Administrator:** User management, access-request management, monitoring infrastructure, and administrative controls.

---

## 2. Key Features

### Environmental Monitoring
- Collects environmental measurements from hardware monitoring stations.
- Supports temperature, humidity, soil moisture, smoke, and wind-related monitoring.
- Stores measurement records with timestamps and device identification.
- Displays monitoring station and data availability status.

### Data Analysis and Risk Assessment
- Reviews environmental measurements.
- Provides historical data analysis.
- Organizes fire-risk assessments into risk categories.
- Supports monitoring of individual modules and their measurements.
- Provides geographical visualization using available GPS information.

### Hardware Module Management
- Module registration and management.
- Device registration and status management.
- Device authentication and credential management.
- Hardware telemetry ingestion.
- GPS coordinates and location information.
- Individual module monitoring.

### Authentication and Access Control
- Separate public, authorized-user, and administrator access.
- Email-based verification.
- Administrator authentication.
- Role-based access restrictions.
- Protected administrative and monitoring workspaces.

### Administrative Management
- Authorized-user management.
- Public access-request review.
- Module and device management.
- Administrative activity logging.
- Session management.

---

## 3. Platform Architecture

Prometheus X consists of a frontend application, backend services, database infrastructure, and hardware monitoring components.

| Component | Responsibility |
|---|---|
| Public Website | Project information and access requests |
| Authorized Workspace | Monitoring, analysis, historical data, and reports |
| Admin Workspace | User, access, and system management |
| Modules System | Hardware module and device management |
| Edge Functions | Backend operations and API processing |
| Database | Structured storage and data management |
| Hardware Stations | Environmental data collection |

### Data Flow

1. Hardware stations collect environmental measurements.
2. Device data is transmitted to the backend.
3. Backend functions validate and process incoming data.
4. Valid measurements are stored in the database.
5. The web application retrieves and presents the available information.
6. Authorized personnel review monitoring information and risk assessments.

---

## 4. Technology Stack

### Frontend
- HTML5
- CSS3
- JavaScript

### Backend and Database
- Supabase
- PostgreSQL
- Supabase Edge Functions
- Database functions and Row Level Security

### Authentication
- Appwrite Authentication
- Supabase Authentication
- Email-based verification

### Deployment
- Cloudflare Workers

---

## 5. Project Structure

```text
Prometheus X/
│
├── index.html
│
├── public/
│   ├── index.html
│   └── images/
│
├── authorized/
│   ├── login.html
│   ├── otp.html
│   ├── overview.html
│   ├── analysis.html
│   ├── past-data.html
│   ├── prediction.html
│   ├── report.html
│   └── settings.html
│
├── admin/
│   ├── login.html
│   ├── otp.html
│   ├── dashboard.html
│   ├── users.html
│   ├── modules.html
│   ├── module-add.html
│   ├── module-devices.html
│   ├── module-settings.html
│   ├── public-requests.html
│   ├── reports.html
│   └── settings.html
│
├── css/
│   ├── admin/
│   ├── authorized/
│   ├── public/
│   └── shared stylesheets
│
├── js/
│   ├── admin/
│   ├── authorized/
│   ├── core/
│   ├── modules/
│   ├── public/
│   └── supabase/
│
└── supabase/
    ├── functions/
    ├── migrations/
    └── README.md
```

---

## 6. Supabase Backend Organization

The project uses two separate Supabase backend projects.

### Main Prometheus X
Responsible for:
- Administrator authentication.
- Authorized-user authentication.
- User management.
- Authorized reports.
- Public access-request operations.

### Prometheus X Modules
Responsible for:
- Module administration.
- Device management.
- Hardware telemetry ingestion.
- Sensor measurement storage.
- Fire-risk assessment records.
- Authorized monitoring data.

Database migration documentation is maintained separately for both projects under `supabase/migrations/`.

---

## 7. Edge Functions

The project includes backend Edge Functions organized by responsibility.

### Main Project Functions
- `px-admin-auth`
- `px-authorized-auth`
- `px-authorized-users`
- `px-reports`

### Modules Project Functions
- `px-authorized-data`
- `px-device-admin`
- `px-modules-registry`
- `px-public-requests`
- `px-telemetry-ingest`

These functions handle backend operations without placing privileged server credentials in the public frontend.

---

## 8. Hardware and Environmental Parameters

The monitoring system is designed around environmental measurements collected by hardware stations.

Supported monitoring parameters include:

| Parameter | Purpose |
|---|---|
| Temperature | Environmental temperature monitoring |
| Humidity | Atmospheric moisture monitoring |
| Soil Moisture | Ground moisture monitoring |
| Smoke | Smoke detection |
| Wind | Wind-condition monitoring |
| GPS | Monitoring station location |

Actual available readings depend on the connected hardware and received telemetry.

---

## 9. Deployment

**Live Website:**  
https://prometheus-x.promx.workers.dev

**Source Repository:**  
GitHub — `PrabinKandel1/prometheus-x` (private repository)

The website is deployed using Cloudflare Workers.

---

## 10. Project Objectives

- Establish a centralized environmental monitoring platform.
- Improve access to field monitoring information.
- Support early identification of potentially dangerous fire-prone conditions.
- Organize environmental data for analysis and assessment.
- Connect hardware monitoring stations with a digital platform.
- Provide responsible authorities with useful monitoring information.

---

## 11. Contributors

**Software Development:** Prabin Kandel  
Frontend development, backend development, database integration, authentication, and platform implementation.

**Hardware Development:** Aarav Baral  
Hardware-side development and environmental monitoring components.

**Hardware Assistant:** Akarsha Acharya  
Assistance with hardware development and related technical activities.

---

## 12. Project Status

Prometheus X includes a public website, authorized workspace, administrator workspace, hardware module management, backend services, and database infrastructure.

The availability of live monitoring information depends on connected hardware, backend services, and incoming data.

---

**PROMETHEUS X**  
*Monitor. Assess. Protect.*