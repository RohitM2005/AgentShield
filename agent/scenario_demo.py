"""AgentShield terminal demonstration."""

import argparse

from agent import Agent
from agentshield_client import GovernanceClient
from config import Config, ConfigError
from tools import SCENARIOS
from transport import AgentError, HttpTransport


class SafeParser(argparse.ArgumentParser):
    def error(self, _message):
        self.print_usage()
        self.exit(2, "Invalid command. Use --help to see the available commands.\n")


def main(argv=None):
    parser = SafeParser(description="AgentShield synthetic governance demonstration")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="list the six canonical scenarios")
    run = commands.add_parser("run", help="submit and monitor one scenario")
    scenarios = {scenario.name: scenario for scenario in SCENARIOS}
    run.add_argument("scenario", choices=scenarios)
    commands.add_parser("all", help="run all six scenarios in order")
    for name, help_text in [
        ("resume", "resume polling the original request and execute if eligible"),
        ("status", "read the original request status without executing"),
    ]:
        commands.add_parser(name, help=help_text).add_argument("request_id", metavar="UUID")
    args = parser.parse_args(argv)
    if args.command == "list":
        for scenario in SCENARIOS:
            print(f"{scenario.name}: {scenario.action} / {scenario.resource}")
        return 0
    try:
        config = Config.load()
        agent = Agent(GovernanceClient(HttpTransport(config)), config)
        print(f"AgentShield {config.mode} mode. Synthetic scenarios only.")
        if args.command == "status":
            agent.show_status(args.request_id)
            return 0
        if args.command == "resume":
            return 0 if agent.resume(args.request_id) else 1
        if args.command == "run":
            return 0 if agent.run(scenarios[args.scenario]) else 1
        for scenario in SCENARIOS:
            if not agent.run(scenario):
                print("Sequence stopped. Use the original request ID to inspect or resume.")
                return 1
        return 0
    except (ConfigError, AgentError) as error:
        print(str(error))
        return 1
    except KeyboardInterrupt:
        print("Stopped safely. Check the original request before submitting anything again.")
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
