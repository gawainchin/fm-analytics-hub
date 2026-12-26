"""Local read-only MCP server. Run python -m fm31.mcp_server."""
from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations, ImageContent, TextContent
from .adapters import execute
from .service import compact,current

load=current

server=FastMCP("FM Analytics Hub 3.2.4")
readonly=ToolAnnotations(readOnlyHint=True,destructiveHint=False,openWorldHint=False)


@server.tool(annotations=readonly,structured_output=False)
def catalog() -> str:
    """Current pin {scope,snapshot}, fixtures, tracking IDs and allowed filters per area. No notebook access."""
    return compact(execute("catalog",{},load))


@server.tool(annotations=readonly,structured_output=False)
def query(pin:dict,request:dict) -> str:
    """Pass the catalog pin and only the listed filters, e.g. {"area":"exits","matches":[id]}. For season form, {"area":"season","view":"players","name":"Vale"}, then use its stable player ID. See also overview, tactics and development."""
    return compact(execute("query",dict(pin=pin,request=request),load))


@server.tool(annotations=readonly,structured_output=False)
def evidence(pin:dict,reference:dict) -> str:
    """Resolve one event reference or {match,side} roster. Optional offset, eight rows."""
    return compact(execute("evidence",dict(pin=pin,reference=reference),load))


@server.tool(annotations=readonly, structured_output=False)
def visual(pin:dict, request:dict) -> list:
    """On request only, draw a PNG from catalog.tracking. Use {kind:'player'|'trio',side:0,panels:[{match:ID,players:[IDs],start:'00:00',end:'HT'}]}. Verify one or three IDs per panel with evidence. Up to two player or four trio panels."""
    from .visual import visual as make_visual
    result = make_visual(pin,request,load=load)
    if "error" in result:
        return [TextContent(type="text",text=compact(result))]
    return [TextContent(type="text",text=result["caption"]),
            ImageContent(type="image",mimeType="image/png",data=result["png"])]


if __name__ == "__main__":
    server.run(transport="stdio")
