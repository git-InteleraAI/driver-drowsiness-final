"""
File: geometry.py

Purpose:
    Store reusable geometric helper functions for facial feature calculations.
"""

import math


def euclidean_distance(point1, point2):
    """
    Purpose:
        Calculate the Euclidean distance between two 2D points.

    Inputs:
        point1: tuple like (x1, y1)
        point2: tuple like (x2, y2)

    Returns:
        float: distance between the two points
    """
    x1, y1 = point1
    x2, y2 = point2
    distance = math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)
    return distance


def midpoint(point1, point2):
    """
    Purpose:
        Compute the midpoint between two 2D points.

    Inputs:
        point1: tuple like (x1, y1)
        point2: tuple like (x2, y2)

    Returns:
        tuple: midpoint as (x_mid, y_mid)
    """
    if point1 is None or point2 is None:
        return 0.0, 0.0

    x1, y1 = point1
    x2, y2 = point2
    return (x1 + x2) / 2.0, (y1 + y2) / 2.0


def safe_divide(numerator, denominator, default=0.0):
    """
    Purpose:
        Safely divide two numbers while avoiding divide-by-zero errors.

    Inputs:
        numerator: value on top
        denominator: value at bottom
        default: value to return if denominator is zero

    Returns:
        float: division result or default value
    """
    if denominator is None or abs(denominator) < 1e-6:
        return default

    return numerator / denominator