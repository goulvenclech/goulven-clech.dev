"""Reads {"analyse": [token], "generate": [tags]} on stdin, answers in kind."""

import json
import sys

import pyhfst

EPSILON = "@_EPSILON_SYMBOL_@"


def load(name):
    return pyhfst.HfstInputStream(f"{sys.argv[1]}/omorfi.{name}.hfst").read()


def answers(transducer, queries):
    return {
        query: sorted({text.replace(EPSILON, "") for text, _ in transducer.lookup(query)})
        for query in queries
    }


request = json.load(sys.stdin)
json.dump(
    {
        "analyse": answers(load("describe"), request.get("analyse", [])),
        "generate": answers(load("generate"), request.get("generate", [])),
    },
    sys.stdout,
)
