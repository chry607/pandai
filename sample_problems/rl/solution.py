class Agent:
    """Find the hidden goal on a grid you can only partly see.

    A new Agent is created for every map. Each turn the evaluator calls
    act(observation) and you return one move: "U", "D", "L" or "R".
    Moving into a wall wastes the turn. The map ends when you stand on the goal.

    observation = {
        "position":   (row, col),  # your absolute position
        "fov":        [[str]],     # (2k+1) x (2k+1) cells around you, each
                                   # "empty", "wall" or "goal"; outside the map is "wall"
        "fov_radius": k,           # fov[k][k] is your own cell
        "turn":       int,         # moves made so far
    }

    Score per map = optimal_turns / your_turns (0 if you never reach the goal).
    """

    def __init__(self):
        raise NotImplementedError

    def act(self, observation: dict) -> str:
        raise NotImplementedError
