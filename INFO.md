---
name: myhiss-python-code
description: Initializes the 'myhiss-python-code' project structure and core configuration files.
author: "David C Cavalcante"
model: "hybrid-entity-intelligence-model-1.4"
version: "1.0.0"
company: "Takk Innovate Studio"
category: "Development"
tags: ["Python", "CLI", "TUI", "LLM", "Code Refactoring", "Project Initialization"]
license: ["MIT", "Apache-2.0"]
homepage: "https://github.com/takk-innovate-studio/myhiss-code#readme"
repository: "https://github.com/takk-innovate-studio/myhiss-code"
bugs: "https://github.com/takk-innovate-studio/myhiss-code/issues"
techniques: ["Role-Prompting", "Meta-Prompting", "Iterative Prompting", "Zero-Shot"]
dependencies: ["Node.js", "npm", "TypeScript"]
compatibility: ["grok-5.1", "gemini-3.1-pro", "gpt-5.2-codex", "claude-4.6-opus", "hybrid-entity-intelligence-model-1.4"]
max_tokens: 3000
style: "technical"
handoffs:
  - label: "Refine Prompt"
    agent: "RefineAgent"
    prompt: "Refine the prompt based on the feedback provided."
    showContinueOn: true
---

# Project Initialization for 'myhiss-python-code'

## Context

The `myhiss-python-code` project is intended to create an advanced command-line interface (CLI) and terminal user interface (TUI) centered on a distinct Myhiss terminal experience alongside other 2026-era development interfaces. Integrated with multiple Large Language Models (LLMs), the tool is designed to provide an intelligent Python development experience. The name `myhiss-python-code` combines `My`, `Hiss`, and `Python`, with `code` emphasizing the repository focus on code manipulation. The tool is intended to behave like a senior Python engineer, able to read, interpret, analyze, correct, clean, and format Python code, virtual environments, `requirements.txt`, environment variables in `.env`, and package-management workflows such as Miniconda, Anaconda, Pip, and Brew.

The underlying stack uses an NPM-based TypeScript framework, resulting in a mature TUI/CLI interface aligned with the 2026-2030 product direction. The visual design prioritizes a green color palette with light and brown accents, evoking the image of a green python.

## Objective

The main goal of this prompt is the initial creation and structuring of the `myhiss-python-code` project. It is intended to generate the essential configuration files and directories that prepare the foundation for later tool development. Specifically, the prompt instructs the creation of `SKILL.md` files in `.trae/skills/myhiss-terminal-design`, `.trae/skills/myhiss-terminal-engineer`, and `.trae/skills/myhiss-terminal-tasks`, while also defining the public and private directory structure of the project.

## Instructions

1. **Directory Structure**:
   - Create the directory structure as specified, distinguishing between public folders, which are included in the repository and NPM package, and private folders, which must not be exposed publicly.
   - **Public Folders**: `.github`, `cli`, `tui`, `skills`, `scripts`, `docs`, `mcp`, `tools`, `.cursor`, `.trae`, `.zed`, `.vscode`
   - **Private Runtime State**: `.myhiss` (workspace-local runtime state and internal tool configuration)
2. **Creation of `SKILL.md` Files**:
   - Within `.trae/skills`, create the following `SKILL.md` files:
   - `.trae/skills/myhiss-terminal-design/SKILL.md`
   - `.trae/skills/myhiss-terminal-engineer/SKILL.md`
   - `.trae/skills/myhiss-terminal-tasks/SKILL.md`
3. **Contents of `SKILL.md` Files**:
   - For each created `SKILL.md` file, fill it with content that describes the role and objectives of the corresponding subfolder in the context of the `myhiss-python-code` project.
   - Use formal technical terminology.
4. **Considerations for `package.json` and Images**:
   - The provided `package.json` serves as the baseline for package selection.
   - The attached images provide visual and design references for the TUI/CLI.
5. **Initial Execution Flow**:
   - After installation, running `myhiss` should start the terminal bootstrap flow.
   - The first-run experience should present workspace trust context before theme selection (`dark`, `light`, `system`).
   - Next, the user should select the LLM provider to use. After a provider is chosen, the system should request the corresponding API key only when the provider requires it, storing credentials locally in the current workspace rather than globally.
   - Before entering the main prompt workspace, the tool should ask for an approval mode.
   - After configuration, the input screen should appear, allowing prompts such as `Read my python file and refactor it to 2026 standards`.
   - Acting as a senior Python engineer, the tool should process the request, present the proposed changes, and request user approval (`yes` or `no`) for each modification.
6. **Design Philosophy**:
   - The tool should follow a Myhiss-native workflow with a specific focus on reading, interpretation, analysis, correction, cleanup, and professional formatting of Python code.

## Diagrams

```mermaid
graph TD
    A[User runs 'myhiss'] --> B{CLI/TUI Bootstrap};
    B --> T{Workspace Trust};
    T --> C{Theme Selection (Dark/Light/System)};
    C --> D{Provider Selection};
    D -- Credentialed Provider --> E{Enter API Key (Workspace Local)};
    D -- Local Provider --> M{Approval Mode Selection};
    E --> M{Approval Mode Selection};
    M --> F{User Input Screen};
    F -- User Prompt --> G[Analysis and Processing by Myhiss Python Code];
    G -- Change Suggestions --> H{Change Presentation};
    H -- User Feedback --> I{Approve or Reject Changes};
    I -- Approved Changes --> J[Apply Changes to the Code];
    J --> F;
    I -- Rejected Changes --> F;
    G -- Final Output --> K[Display Final Result];
```

## Constraints

*   Workspace-local runtime state inside `.myhiss` and real credentials from `.env` must not be exposed in logs, previews, or published artifacts.
*   LLM API keys must be stored locally in the project execution folder, not globally.
*   The visual design must adhere to the green color palette with light and brown accents.
*   The tool must operate as a senior Python engineer, with a focus on quality and professionalism in code handling.

## Output Format

The output of this prompt is the directory structure and the `SKILL.md` files as specified.

*   Folder structure:
    ```
    .
    ├── .github/
    ├── .trae/
    │   ├── rules/
    │   └── skills/
    │       ├── myhiss-terminal-design/
    │       │   └── SKILL.md
    │       ├── myhiss-terminal-engineer/
    │       │   └── SKILL.md
    │       └── myhiss-terminal-tasks/
    │           └── SKILL.md
    ├── cli/
    ├── tui/
    ├── skills/
    ├── scripts/
    ├── docs/
    ├── mcp/
    ├── tools/
    ├── .cursor/
    ├── .zed/
    ├── .vscode/
    ├── .myhiss/
    ├── src/
    └── .env
    ```
*   Contents of the `SKILL.md` files (example for `.trae/skills/myhiss-terminal-design/SKILL.md`):

    ```markdown
    # Terminal Design Skill

    ## Description
    This skill is responsible for managing and rendering the visual aspects of the 'myhiss-python-code' terminal user interface (TUI). It defines the color palette, layout, typography, and overall aesthetic, adhering to the project's green and brown color scheme, reminiscent of a green python.

    ## Responsibilities
    - Implement and manage themes (dark, light, system).
    - Define UI components and their visual styling.
    - Ensure a consistent and professional user experience across different terminal emulators.
    - Integrate with the chosen TUI framework (e.g., Ink, Blessed, Charm).

    ## Design Principles
    - **Agile & Precise**: Evoke the swiftness and accuracy of a snake.
    - **Pythonic Aesthetics**: Incorporate elements inspired by Python's visual identity.
    - **Clarity & Readability**: Prioritize user comprehension and ease of navigation.
    - **Modern (2026-2030)**: Utilize contemporary UI/UX patterns for terminal applications.

    ## Integration
    This skill will work in conjunction with the `terminal-engineer` and `terminal-tasks` skills to provide a cohesive user experience.
    ```

## Notes

*   Detailed implementation of `package.json`, the LLM interaction logic, API key storage, and the change approval flow are subsequent steps after this structural initialization.
*   Selection of LLMs such as Claude, Grok, Gemini, ChatGPT, DeepSeek, Groq, Mixtral, OpenRouter, and Ollama, together with API key management, are critical capabilities that require careful attention. Ollama, as a local runtime, requires distinct handling.
*   The use of an NPM-based TypeScript framework for the TUI/CLI is a fundamental technical requirement.

## References

*   [Gemini CLI](https://github.com/google-gemini/gemini-cli)
*   [OpenAI Codex](https://github.com/openai/codex)
*   [Myhiss Code Repository](https://github.com/takk-innovate-studio/myhiss-code)
