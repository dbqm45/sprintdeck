Feature: Room links

  A room is reached by its link. A link that is not a room's, or a room that does not exist, is said so.

  Scenario: A room that does not exist
    When the user opens "/r/zzzzzzzzzzzz"
    Then the page shows "This room doesn't exist"

  Scenario: Text that is not a room link
    Given the user opens "/"
    When the user fills "label:Join" with "not a link"
    And the user clicks "role:button=Join"
    Then the page shows "That doesn't look like a room link."
