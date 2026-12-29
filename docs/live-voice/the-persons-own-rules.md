# A call and the person's own rules

A spoken answer follows the person's runbooks and directions as a typed one does, the name they asked to be called included.
Two places make that so.

- **The first mate.**
  The note under a spoken message (`spokenOnACallNote`,
  `src/core/orchestrator/wakes.ts`) has it read a runbook's guide whose moment has come before it says anything,
  in the same command as its first lookup.
  Directions ride in every turn, but a runbook is one line until its guide is read, and a short spoken answer often needs no other tool call that would prompt the reading.
  An answer that needs no lookup starts later by the time that reading takes, about three seconds on Claude; one that looks something up anyway starts no later.
- **The voice.**
  Its instructions (`nameInstructions`,
  `src/core/prompts/liveVoiceCall.ts`) say it does not know what the person asked to be called:
  it never calls them Captain or a name of its own,
  keeps the name a result gives and uses it for the rest of the call,
  and starts work when they ask what it calls them or how they asked to be treated.

The voice is never given the person's directions or runbooks.
They would reach the voice's provider, and the approval screen, which lists what is sent, does not name them.
So the hello at the start of a call carries no name until a result gives one.

Calls 17 and 18 of the call replay (`docs/live-voice.md`, "The call replay") hold this.
A result that calls the person by a name has it in the request's `name`.
`calledCaptain` lists the words that call the person Captain, and `nameLost` each result said without its name; a voice with either does not pass.
