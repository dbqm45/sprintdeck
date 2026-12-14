Feature: Estimating in a room

  A host creates a room from the landing page and estimates the items with the team. These scenarios have one
  person in the room: the host votes alone, so a round has too few votes to judge and the host picks the estimate.

  Scenario: A host creates a room and keeps the host link
    Given the user opens "/"
    When the user fills "label:Room title" with "Refinement ${UNIQUE}"
    And the user fills "label:Your name" with "Anna"
    And the user clicks "role:radio=Fibonacci"
    And the user clicks "role:button=Create room"
    Then the URL contains "/r/"
    And the page shows "Save your host link"
    When the user clicks "role:button=I've saved it"
    Then the page shows "Refinement ${UNIQUE}"

  Scenario: The host estimates an item alone
    Given the user opens "/"
    And the user fills "label:Room title" with "Solo ${UNIQUE}"
    And the user fills "label:Your name" with "Anna"
    And the user clicks "role:button=Create room"
    And the user clicks "role:button=I've saved it"
    When the user fills "label:New item" with "Refund flow"
    And the user clicks "role:button=Add"
    And the user clicks "role:button=Start voting"
    And the user clicks "role:button=5"
    Then the page shows "Everyone has voted"
    When the user clicks "role:button=Reveal cards"
    Then the page shows "Insufficient data"
    When the user clicks "role:button=5"
    And the user clicks "role:button=Confirm 5"
    Then the page shows "Every item is estimated or skipped."
