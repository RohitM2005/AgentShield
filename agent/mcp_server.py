"""Local MCP protocol entry point. The operator supplies one scoped launch identity."""

import asyncio
from functools import partial
import json
import logging
import os
import sys

import anyio
from mcp import stdio_server, types
from mcp.server import Server

from config import ConfigError
from mcp_security import CallLimits, gateway_call, process_config
from mcp_workflow import FIXTURES, Workflow


MAX_FRAME = 16 * 1024


async def input_frames(stream):
    while True:
        line = await anyio.to_thread.run_sync(stream.readline, MAX_FRAME + 1, abandon_on_cancel=True)
        if not line or len(line) > MAX_FRAME:
            return
        yield line.decode("utf-8")


def definition(name, description, field, constraint, read_only=False):
    return types.Tool(name=name, description=description, input_schema={
        "type": "object", "required": [field], "additionalProperties": False,
        "properties": {field: {"type": "string", **constraint}},
    }, annotations=types.ToolAnnotations(read_only_hint=read_only, open_world_hint=False,
                                         idempotent_hint=read_only))


async def serve():
    config = process_config()
    call = partial(gateway_call, config=config)
    workflow = Workflow(call)
    controlled = None
    identifier = {"minLength": 36, "maxLength": 36, "format": "uuid",
                  "pattern": r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"}
    catalog = [
        definition("run_synthetic_scenario", "Submit one fixed synthetic proposal. An ALLOW can execute. "
                   "For PENDING, use the Approval Center and keep the request ID.",
                   "scenario", {"enum": list(FIXTURES)}),
        definition("request_status", "Read the owning agent's original request.", "requestId", identifier, True),
        definition("execute_authorized", "Check the original request and attempt its authorized synthetic effect once.",
                   "requestId", identifier),
    ]
    if config.mode == "live" and os.environ.get("AGENTSHIELD_MCP_CONTROLLED_FILES") == "true":
        from controlled_file_mcp import ControlledFileWorkflow, OPERATIONS, RESOURCES, TOOLS
        controlled = ControlledFileWorkflow(call, CallLimits())
        catalog.extend((
            types.Tool(name=TOOLS[0], description="Propose one synthetic file operation for human approval.",
                       input_schema={"type": "object", "required": ["action", "resourceId"],
                                     "additionalProperties": False,
                                     "properties": {
                                         "action": {"type": "string", "enum": list(OPERATIONS)},
                                         "resourceId": {"type": "string", "enum": list(RESOURCES)},
                                     }},
                       annotations=types.ToolAnnotations(read_only_hint=False, idempotent_hint=False,
                                                        open_world_hint=False)),
            definition(TOOLS[1], "Read the status of an owned controlled-file request.", "requestId", identifier, True),
            definition(TOOLS[2], "Claim an approved controlled-file request once.", "requestId", identifier),
        ))

    async def list_tools(context, params):
        return types.ListToolsResult(tools=catalog)

    async def call_tool(context, params):
        selected = controlled if controlled is not None and params.name in TOOLS else workflow
        result = await selected.invoke(params.name, params.arguments)
        return types.CallToolResult(content=[types.TextContent(type="text", text=json.dumps(result))],
                                    structured_content=result, is_error="error" in result)

    server = Server("AgentShield synthetic gateway", on_list_tools=list_tools, on_call_tool=call_tool)
    async with stdio_server(stdin=input_frames(sys.stdin.buffer)) as (reader, writer):
        await server.run(reader, writer, server.create_initialization_options())


if __name__ == "__main__":
    # SDK diagnostics may contain parser inputs; stdout belongs exclusively to MCP.
    logging.disable(logging.CRITICAL)
    try:
        asyncio.run(serve())
    except ConfigError as error:
        sys.exit(f"Local MCP configuration error: {error}")
    except KeyboardInterrupt:
        pass
    except Exception:
        sys.exit("The local MCP session ended unexpectedly.")
