import { describe, expect, test } from "bun:test"
import { truncateText } from "../../../src/shared/text/truncate"

describe("truncateText", () => {
  test("returns the value unchanged when shorter than max", () => {
    //#given a string shorter than max
    const value = "hi"
    //#when
    const output = truncateText(value, 5)
    //#then it is unchanged
    expect(output).toBe("hi")
  })

  test("returns the value unchanged when length equals max", () => {
    //#given a string exactly max long
    const value = "hello"
    //#when
    const output = truncateText(value, 5)
    //#then it is unchanged
    expect(output).toBe("hello")
  })

  test("truncates and appends a single ellipsis when over max", () => {
    //#given a string longer than max
    const value = "hello world"
    //#when
    const output = truncateText(value, 5)
    //#then it has length max ending with the ellipsis
    expect(output).toBe("hell…")
    expect(output.length).toBe(5)
  })

  test("returns a lone ellipsis when max is 1", () => {
    //#given a non-empty string and max of one
    const value = "hello"
    //#when
    const output = truncateText(value, 1)
    //#then only the ellipsis fits
    expect(output).toBe("…")
  })

  test("returns an empty string when max is zero or negative", () => {
    //#given max values that leave no room
    //#when
    //#then both truncate to empty
    expect(truncateText("hello", 0)).toBe("")
    expect(truncateText("hello", -3)).toBe("")
  })

  test("returns an empty string for an empty input when max is positive", () => {
    //#given an empty string
    //#when
    const output = truncateText("", 4)
    //#then it stays empty
    expect(output).toBe("")
  })
})
