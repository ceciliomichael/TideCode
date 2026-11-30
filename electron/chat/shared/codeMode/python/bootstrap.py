"""Python syntax and JSON adapters for TideCode's isolated tool bridge."""

import ast as _ast
import builtins as _builtins
import json as _json
import sys as _sys
import traceback as _traceback
import types as _types
from js import __tidecodeCall as _call, __tidecodePayload as _payload


def _validate_json(value):
    if value is None or isinstance(value, (str, bool)):
        return
    if isinstance(value, int):
        if abs(value) > 9007199254740991:
            raise ValueError("Convert integers outside the JSON safe integer range to strings.")
        return
    if isinstance(value, float):
        return
    if isinstance(value, list):
        for item in value:
            _validate_json(item)
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str):
                raise TypeError("Tool inputs and returned dictionaries require string keys.")
            _validate_json(item)
        return
    raise TypeError("Return JSON-compatible data: convert tuples, sets, bytes, and class instances explicitly.")


class _Tools:
    def __init__(self, path=""):
        self._path = path

    def __getattr__(self, name):
        path = f"{self._path}.{name}" if self._path else name
        return _Tools(path)

    async def __call__(self, *arguments, **keyword_arguments):
        if len(arguments) != 1 or keyword_arguments:
            raise TypeError(
                f"tools.{self._path} accepts exactly one input value, normally a dictionary. "
                "Put payloads next to code in the outer exec JSON arguments, "
                "never in a second tool argument or a payloads keyword argument."
            )
        value = arguments[0]
        _validate_json(value)
        serialized = _json.dumps([value], ensure_ascii=False, allow_nan=False)
        try:
            response = await _call(self._path, serialized)
        except Exception as error:
            # The JS bridge already enforces discovery, schemas and authority.
            raise RuntimeError(str(error)) from None
        return _json.loads(response)


class _Payloads(dict):
    def __missing__(self, key):
        if not isinstance(key, str):
            raise KeyError("Payload keys must be strings.")
        return _payload(key)


def _create_tools_module(paths):
    root = _types.ModuleType("tools", "TideCode's authorized tool APIs.")
    root.__path__ = []
    modules = {"": root}
    _sys.modules["tools"] = root
    for path in paths:
        segments = path.split(".")
        for index, segment in enumerate(segments):
            parent_path = ".".join(segments[:index])
            current_path = ".".join(segments[:index + 1])
            parent = modules[parent_path]
            if index == len(segments) - 1:
                setattr(parent, segment, _Tools(path))
            elif current_path not in modules:
                module_name = "tools." + current_path
                module = _types.ModuleType(module_name)
                module.__path__ = []
                modules[current_path] = module
                _sys.modules[module_name] = module
                setattr(parent, segment, module)
    return root


async def _tidecode_run(source, payload_json, paths_json):
    program_started = False
    namespace = {
        "__builtins__": _builtins,
        "__name__": "__tidecode_exec__",
        "tools": _create_tools_module(_json.loads(paths_json)),
        "payloads": _Payloads(_json.loads(payload_json)),
    }
    try:
        # Wrap parsed statements, never source text: adding indentation changes
        # multiline string values and shifts Python's source diagnostics.
        source_tree = _ast.parse(source, filename="tidecode-exec.py")
        wrapper_tree = _ast.parse("async def __tidecode_program():\n    pass\n")
        if source_tree.body:
            wrapper_tree.body[0].body = source_tree.body
        _ast.fix_missing_locations(wrapper_tree)
        program = compile(wrapper_tree, "tidecode-exec.py", "exec")
        exec(program, namespace)
        program_started = True
        output = await namespace["__tidecode_program"]()
        _validate_json(output)
        return _json.dumps({"output": output}, ensure_ascii=False, allow_nan=False)
    except Exception as error:
        location = None
        kind = type(error).__name__
        message = str(error)
        if isinstance(error, SyntaxError) and not program_started:
            kind = "ParseError"
            message = error.msg
            location = {
                "line": max(1, error.lineno or 1),
                "column": max(1, error.offset or 1),
            }
            message += "\n\nNo tools ran: the Python program could not be parsed."
            if "payloads" in source:
                message += (
                    " Put literal file contents in payloads next to code in the outer exec JSON, "
                    'then use payloads["source"] in Python. '
                    'For example: {"code": "return await tools.write({\\\"path\\\": '
                    '\\\"example.py\\\", \\\"content\\\": payloads[\\\"source\\\"]})", '
                    '"payloads": {"source": "exact file text"}}.'
                )
            message += " Correct the program before retrying; do not resubmit the same malformed code."
        else:
            for frame in _traceback.extract_tb(error.__traceback__):
                if frame.filename == "tidecode-exec.py":
                    location = {"line": max(1, frame.lineno), "column": 1}
        return _json.dumps({
            "error": {"kind": kind, "message": message, "location": location}
        }, ensure_ascii=False)
