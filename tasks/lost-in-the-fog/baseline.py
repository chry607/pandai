"""Baseline: a random walk that never steps into a wall it can see. Seeded, so every run is the same."""
import random

MOVES = {"U": (-1, 0), "D": (1, 0), "L": (0, -1), "R": (0, 1)}


class Agent:
    def __init__(self):
        self.rng = random.Random(0)

    def act(self, observation: dict) -> str:
        k, fov = observation["fov_radius"], observation["fov"]
        for move, (dr, dc) in MOVES.items():
            if fov[k + dr][k + dc] == "goal":
                return move
        open_moves = [m for m, (dr, dc) in MOVES.items() if fov[k + dr][k + dc] != "wall"]
        return self.rng.choice(open_moves or list(MOVES))
