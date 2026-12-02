"""Tiny, safe arithmetic evaluator for formula-based rule limits (no eval())."""
import ast
import operator as op

_OPS = {ast.Add: op.add, ast.Sub: op.sub, ast.Mult: op.mul, ast.Div: op.truediv,
        ast.USub: op.neg, ast.UAdd: op.pos}
_FUNCS = {"min": min, "max": max, "abs": abs, "round": round}


class MissingInput(Exception):
    def __init__(self, name):
        super().__init__(name)
        self.name = name


def eval_expr(expr: str, values: dict) -> float:
    def _e(n):
        if isinstance(n, ast.Expression):
            return _e(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)):
            return n.value
        if isinstance(n, ast.Name):
            if values.get(n.id) is None:
                raise MissingInput(n.id)
            return values[n.id]
        if isinstance(n, ast.BinOp) and type(n.op) in _OPS:
            return _OPS[type(n.op)](_e(n.left), _e(n.right))
        if isinstance(n, ast.UnaryOp) and type(n.op) in _OPS:
            return _OPS[type(n.op)](_e(n.operand))
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in _FUNCS and not n.keywords:
            return _FUNCS[n.func.id](*[_e(a) for a in n.args])
        raise ValueError(f"Unsupported expression element: {ast.dump(n)}")
    return float(_e(ast.parse(expr, mode="eval")))
