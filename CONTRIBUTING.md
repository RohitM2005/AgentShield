# Team workflow
Create private repository and invite friend. Both branch from approved contract commit. Developer 1 feature/frontend-agent; developer 2 feature/backend. Commit small changes; push branch; open pull request. Never force push or commit secrets. Merge into integration branch after review; run tests then PR to main. Resolve shared contract changes together. If backend absent, owner can explicitly take over on feature/backend-fallback; inspect existing work before coding.

## Windows CMD setup after approval

Wait for separate user approval for Git setup and explicit team approval of the contract. In GitHub create an empty **private** repository named AgentShield, without a generated README, license or ignore file. Use Git Credential Manager for authentication. Keep tokens out of URLs. Run these commands from the workspace root.

```bat
git init -b main
git status --short --untracked-files=all
git ls-files
git check-ignore -v frontend/.env agent/.env backend/.env backend/application-local.properties
git add --dry-run .
```

Inspect the candidate file list locally. Only blank or clearly synthetic example credentials belong in templates. Stop if an unexpected private file, key, archive, database dump, or generated output appears. After reviewing the list, stage and inspect the actual snapshot.

```bat
git add .
git ls-files --cached
git diff --cached --name-status
git diff --cached --check
git grep --cached -I -l -i -E "password|api[_-]?key|secret|token|BEGIN .*PRIVATE KEY"
git diff --cached
```

The grep command lists candidate filenames. Inspect their staged values privately, including matches in legitimate templates and docs. Git diff and grep are aids to manual review. Keep diff output out of shared logs and chat. If a secret appears, stop before committing, remove it from the index and repeat the review. After sign-off, enter the real HTTPS clone URL at the prompt.

```bat
git commit -m "Approve AgentShield foundation and shared API contract"
set /p "AGENTSHIELD_REMOTE=Private repository HTTPS URL: "
git remote add origin "%AGENTSHIELD_REMOTE%"
git push -u origin main
git switch -c feature/frontend-agent main
git push -u origin feature/frontend-agent
```

Invite Developer 2 to the private repository. In their separate CMD workspace, create the backend branch from the approved main commit.

```bat
set /p "AGENTSHIELD_REMOTE=Private repository HTTPS URL: "
git clone "%AGENTSHIELD_REMOTE%" AgentShield
cd AgentShield
git switch -c feature/backend origin/main
git push -u origin feature/backend
```

When both reviewed feature branches are ready, use a clean workspace to create the integration branch.

```bat
git fetch origin
git switch -c integration/mvp origin/main
git push -u origin integration/mvp
```

Target reviewed feature PRs at integration/mvp. After live checks and team approval, open the integration PR to main.
