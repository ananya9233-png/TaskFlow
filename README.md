# TaskFlow

TaskFlow helps you turn a goal into daily tasks, organize deadlines, and track your progress.

## Live demo

**[Open TaskFlow on Render](https://taskflow-ejix.onrender.com/)**

Click **Try demo** to explore a private workspace with sample tasks. No sign-up is needed. The demo expires after 24 hours.

Render hosts both the website and the API. The first visit after a period of inactivity may take about a minute.

## Features

- Plan up to 14 days of tasks using templates or AI suggestions.
- Organize tasks with priorities, subtasks, due dates, and recurring schedules.
- Switch between a list, calendar, and drag-and-drop Kanban board.
- Use a Pomodoro timer and track completion streaks and weekly progress.
- Sign in with Google or email and set up deadline reminders.

AI planning and email reminders require a verified account.

![TaskFlow dashboard showing task progress and upcoming deadlines](docs/dashboard.png)

[Kanban board](docs/board.png) · [Mobile dark mode](docs/mobile.png)

## Built with

HTML, CSS, JavaScript, Node.js, Express, Firebase Firestore, Google Identity Services, Gemini, and the Gmail API.

## Run locally

1. Install Node.js 22 or later and run `npm ci`.
2. Copy [`.env.example`](.env.example) to `.env` and fill in your Firebase credentials and JWT secret. Google sign-in, AI, and email settings are optional.
3. Run `npm start` and open [localhost:5000](http://localhost:5000).

Run `npm test` for the automated tests.

Built by [Ananya Sharma](https://github.com/ananya9233-png).
